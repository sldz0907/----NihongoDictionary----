using System.Text.Json;
using Kotoba.Core.Dictionary;
using Kotoba.Infrastructure.Persistence;
using Npgsql;

namespace Kotoba.Infrastructure.Dictionary;

public sealed class PostgresDictionaryStore(NpgsqlDataSource dataSource) : IDictionaryStore
{
    private static readonly JsonSerializerOptions Json = new(JsonSerializerDefaults.Web);
    private static readonly string SearchSql = SqlFiles.Read("Search"), DetailSql = SqlFiles.Read("Detail");

    public async Task<SearchPage> SearchAsync(string key, string direction, int page, int pageSize, CancellationToken ct,
        string original = "", string scope = "all", bool suggest = false, string[]? prefixes = null)
    {
        await using var command = dataSource.CreateCommand(SearchSql);
        command.Parameters.AddWithValue("key", key);
        command.Parameters.AddWithValue("original", original);
        command.Parameters.AddWithValue("scope", scope);
        command.Parameters.AddWithValue("direction", direction);
        command.Parameters.AddWithValue("suggest", suggest);
        command.Parameters.AddWithValue("prefixes", prefixes ?? []);
        command.Parameters.AddWithValue("page", page);
        command.Parameters.AddWithValue("size", pageSize);
        command.Parameters.AddWithValue("offset", (page - 1) * pageSize);
        return JsonSerializer.Deserialize<SearchPage>((string)(await command.ExecuteScalarAsync(ct))!, Json)!;
    }

    public async Task<EntryDetail?> GetAsync(Guid id, CancellationToken ct)
    {
        await using var command = dataSource.CreateCommand(DetailSql);
        command.Parameters.AddWithValue("id", id);
        return await command.ExecuteScalarAsync(ct) is string json ? JsonSerializer.Deserialize<EntryDetail>(json, Json) : null;
    }
    public async Task<JsonElement?> GetKanjiAsync(string character, CancellationToken ct)
    {
        await using var command = dataSource.CreateCommand(SqlFiles.Read("Kanji"));
        command.Parameters.AddWithValue("character", character);
        return await command.ExecuteScalarAsync(ct) is string json ? JsonSerializer.Deserialize<JsonElement>(json) : null;
    }
}
