using System.Security.Cryptography;
using System.Text.Json;
using System.Text.Json.Nodes;
using Kotoba.Core.Dictionary;
using Kotoba.Infrastructure.Persistence;
using Npgsql;
using NpgsqlTypes;

namespace Kotoba.Infrastructure.Importing;

public sealed class DictionaryImporter(NpgsqlDataSource source)
{
    public async Task<string> ImportAsync(string path, bool dryRun, CancellationToken ct = default)
    {
        var bytes = await File.ReadAllBytesAsync(path, ct);
        var batch = JsonNode.Parse(bytes)?.AsObject() ?? throw new InvalidDataException("Expected JSON object.");
        var checksum = Convert.ToHexStringLower(SHA256.HashData(bytes));
        var entries = batch["entries"]?.AsArray() ?? throw new InvalidDataException("Missing entries.");
        if (entries.Count == 0 && batch["kanji"] is not JsonArray { Count: > 0 })
            throw new InvalidDataException("Expected at least one entry or Kanji record.");
        if (batch["relationsOnly"]?.GetValue<bool>() != true)
        foreach (var entry in entries)
        {
            foreach (var form in entry!["forms"]!.AsArray())
                form!["lookupKey"] = LookupText.Japanese(form["text"]!.GetValue<string>());
            foreach (var sense in entry["senses"]!.AsArray())
                foreach (var gloss in sense!["glosses"]!.AsArray())
                    gloss!["lookupKey"] = gloss["lang"]!.GetValue<string>() == "vi"
                        ? LookupText.Vietnamese(gloss["text"]!.GetValue<string>()) : gloss["text"]!.GetValue<string>();
        }
        await using var conn = await source.OpenConnectionAsync(ct);
        await using var tx = await conn.BeginTransactionAsync(ct);
        await using (var input = new NpgsqlCommand("""
            SELECT pg_advisory_xact_lock(hashtextextended('kotoba:import',0));
            CREATE TEMP TABLE kotoba_import_input(payload jsonb, checksum text, report jsonb) ON COMMIT DROP;
            INSERT INTO kotoba_import_input(payload,checksum) VALUES(@payload,@checksum);
            """, conn, tx))
        {
            input.Parameters.AddWithValue("payload", NpgsqlDbType.Jsonb, batch.ToJsonString());
            input.Parameters.AddWithValue("checksum", checksum);
            await input.ExecuteNonQueryAsync(ct);
        }
        await using (var import = new NpgsqlCommand(SqlFiles.Read("Import"), conn, tx)) await import.ExecuteNonQueryAsync(ct);
        await using var read = new NpgsqlCommand("SELECT report::text FROM kotoba_import_input", conn, tx);
        var report = (string)(await read.ExecuteScalarAsync(ct))!;
        if (dryRun) await tx.RollbackAsync(ct); else await tx.CommitAsync(ct);
        return report;
    }
}
