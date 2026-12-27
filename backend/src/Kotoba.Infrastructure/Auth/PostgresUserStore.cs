using System.Data;
using Kotoba.Core.Auth;
using Npgsql;
using NpgsqlTypes;

namespace Kotoba.Infrastructure.Auth;

public sealed class PostgresUserStore(NpgsqlDataSource source) : IUserStore
{
    private const string SelectProfile = "SELECT id,display_name,email,avatar_url FROM auth.users";
    public async Task<UserProfile?> GetAsync(Guid id, CancellationToken ct)
    {
        await using var cmd = source.CreateCommand(SelectProfile + " WHERE id=@id");
        cmd.Parameters.AddWithValue("id", id);
        return await ReadAsync(cmd, ct);
    }

    public async Task<UserProfile> SignInAsync(GoogleIdentity identity, CancellationToken ct)
    {
        await using var connection = await source.OpenConnectionAsync(ct);
        await using var tx = await connection.BeginTransactionAsync(IsolationLevel.ReadCommitted, ct);
        await using (var lockCmd = new NpgsqlCommand("SELECT pg_advisory_xact_lock(hashtextextended('kotoba:google:' || @sub, 0))", connection, tx))
        {
            lockCmd.Parameters.AddWithValue("sub", identity.Subject);
            await lockCmd.ExecuteNonQueryAsync(ct);
        }
        await using var find = new NpgsqlCommand(SelectProfile +
            " WHERE id=(SELECT user_id FROM auth.external_logins WHERE provider='google' AND subject=@sub)", connection, tx);
        find.Parameters.AddWithValue("sub", identity.Subject);
        var existing = await ReadAsync(find, ct);
        if (existing is not null) { await tx.CommitAsync(ct); return existing; }
        var user = new UserProfile(Guid.NewGuid(), identity.DisplayName, identity.Email, identity.AvatarUrl);
        await using var create = new NpgsqlCommand("""
            INSERT INTO auth.users(id,display_name,email,avatar_url) VALUES(@id,@name,@email,@avatar);
            INSERT INTO auth.external_logins(provider,subject,user_id) VALUES('google',@sub,@id);
            """, connection, tx);
        create.Parameters.AddWithValue("id", user.Id);
        create.Parameters.AddWithValue("name", user.DisplayName);
        create.Parameters.AddWithValue("email", NpgsqlDbType.Text, (object?)user.Email ?? DBNull.Value);
        create.Parameters.AddWithValue("avatar", NpgsqlDbType.Text, (object?)user.AvatarUrl ?? DBNull.Value);
        create.Parameters.AddWithValue("sub", identity.Subject);
        await create.ExecuteNonQueryAsync(ct);
        await tx.CommitAsync(ct);
        return user;
    }

    private static async Task<UserProfile?> ReadAsync(NpgsqlCommand cmd, CancellationToken ct)
    {
        await using var reader = await cmd.ExecuteReaderAsync(ct);
        return await reader.ReadAsync(ct) ? new(reader.GetGuid(0), reader.GetString(1),
            reader.IsDBNull(2) ? null : reader.GetString(2), reader.IsDBNull(3) ? null : reader.GetString(3)) : null;
    }
}
