using Npgsql;

namespace Kotoba.Infrastructure.Persistence;

public static class KotobaDatabaseConnection
{
    public static string? Resolve(string? connectionString, string? databaseUrl)
    {
        if (!string.IsNullOrWhiteSpace(connectionString)) return connectionString;
        if (string.IsNullOrWhiteSpace(databaseUrl)) return null;

        if (!Uri.TryCreate(databaseUrl, UriKind.Absolute, out var uri)
            || uri.Scheme is not ("postgres" or "postgresql")
            || string.IsNullOrEmpty(uri.Host)
            || uri.AbsolutePath.Length < 2
            || !string.IsNullOrEmpty(uri.Fragment)
            || uri.Port == 0)
            throw new InvalidOperationException("DATABASE_URL must be a PostgreSQL URL with a host and database.");

        var credentials = uri.UserInfo.Split(':', 2);
        if (credentials.Length != 2 || credentials[0].Length == 0)
            throw new InvalidOperationException("DATABASE_URL must include a PostgreSQL user and password.");

        var settings = new NpgsqlConnectionStringBuilder
        {
            Host = uri.IdnHost,
            Port = uri.IsDefaultPort ? 5432 : uri.Port,
            Username = Uri.UnescapeDataString(credentials[0]),
            Password = Uri.UnescapeDataString(credentials[1]),
            Database = Uri.UnescapeDataString(uri.AbsolutePath[1..]),
            SslMode = SslMode.Require,
        };

        foreach (var option in uri.Query.TrimStart('?').Split('&', StringSplitOptions.RemoveEmptyEntries))
        {
            var parts = option.Split('=', 2);
            if (parts.Length != 2 || !parts[0].Equals("sslmode", StringComparison.OrdinalIgnoreCase))
                throw new InvalidOperationException("Use ConnectionStrings__Kotoba for advanced PostgreSQL connection settings.");

            settings.SslMode = parts[1].ToLowerInvariant() switch
            {
                "disable" => SslMode.Disable,
                "allow" => SslMode.Allow,
                "prefer" => SslMode.Prefer,
                "require" => SslMode.Require,
                "verify-ca" => SslMode.VerifyCA,
                "verify-full" => SslMode.VerifyFull,
                _ => throw new InvalidOperationException("DATABASE_URL contains an invalid sslmode."),
            };
        }

        return settings.ConnectionString;
    }
}
