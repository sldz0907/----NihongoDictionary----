using Kotoba.Core.Auth;
using Kotoba.Infrastructure.Importing;
using Kotoba.Infrastructure.Persistence;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.AspNetCore.TestHost;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.DependencyInjection.Extensions;
using Npgsql;
using Xunit;

namespace Kotoba.Tests;

public sealed class PostgresFixture : IAsyncLifetime
{
    private string? isolatedConnection;
    public NpgsqlDataSource Db { get; private set; } = null!;
    public WebApplicationFactory<Program> Factory { get; private set; } = null!;
    public DictionaryImporter Importer => new(Db);
    public static string Data(string name) => Path.Combine(AppContext.BaseDirectory, "Fixtures", name);

    public async Task InitializeAsync()
    {
        var cs = Environment.GetEnvironmentVariable("KOTOBA_TEST_CONNECTION")
            ?? throw new InvalidOperationException("Set KOTOBA_TEST_CONNECTION to an isolated PostgreSQL test database.");
        var dbName = new NpgsqlConnectionStringBuilder(cs).Database;
        if (dbName is null || !dbName.StartsWith("kotoba_test", StringComparison.Ordinal))
            throw new InvalidOperationException("The test database name must start with kotoba_test.");
        var builder = new NpgsqlConnectionStringBuilder(cs);
        var temporaryName = "kotoba_test_" + Guid.NewGuid().ToString("N");
        var adminConnection = new NpgsqlConnectionStringBuilder(cs) { Database = "postgres" };
        await using (var admin = new NpgsqlConnection(adminConnection.ConnectionString))
        {
            await admin.OpenAsync();
            await using var create = new NpgsqlCommand($"CREATE DATABASE {temporaryName}", admin);
            await create.ExecuteNonQueryAsync();
        }
        builder.Database = temporaryName;
        cs = builder.ConnectionString;
        isolatedConnection = cs;
        Environment.SetEnvironmentVariable("ConnectionStrings__Kotoba", cs);
        Environment.SetEnvironmentVariable("Google__ClientId", "test-only-not-a-google-client");
        var options = new DbContextOptionsBuilder<KotobaDbContext>().UseNpgsql(cs).Options;
        await using var context = new KotobaDbContext(options);
        await context.Database.MigrateAsync();
        await context.Database.MigrateAsync();
        Db = NpgsqlDataSource.Create(cs);
        await Importer.ImportAsync(Data("kanji.json"), false);
        await Importer.ImportAsync(Data("jmdict-entries.json"), false);
        await Importer.ImportAsync(Data("jmdict-relations.json"), false);
        Factory = new WebApplicationFactory<Program>().WithWebHostBuilder(builder => builder.ConfigureTestServices(services =>
        {
            services.RemoveAll<IGoogleIdentityVerifier>();
            services.AddSingleton<IGoogleIdentityVerifier, TestVerifier>();
        }));
    }

    public HttpClient Client() => Factory.CreateClient(new WebApplicationFactoryClientOptions
    { BaseAddress = new Uri("https://localhost"), AllowAutoRedirect = false });

    public async Task DisposeAsync()
    {
        if (Factory is not null) await Factory.DisposeAsync();
        if (Db is not null) await Db.DisposeAsync();
        if (isolatedConnection is not null)
        {
            var builder = new NpgsqlConnectionStringBuilder(isolatedConnection);
            var name = builder.Database!;
            if (!System.Text.RegularExpressions.Regex.IsMatch(name, "^kotoba_test_[a-f0-9]{32}$")) throw new InvalidOperationException("Unsafe test database name");
            builder.Database = "postgres";
            await using var admin = new NpgsqlConnection(builder.ConnectionString);
            await admin.OpenAsync();
            await using var drop = new NpgsqlCommand($"DROP DATABASE {name} WITH (FORCE)", admin);
            await drop.ExecuteNonQueryAsync();
        }
    }

    private sealed class TestVerifier : IGoogleIdentityVerifier
    {
        public Task<GoogleIdentity?> VerifyAsync(string credential, CancellationToken ct) => Task.FromResult<GoogleIdentity?>(
            credential.StartsWith("valid-test:", StringComparison.Ordinal)
                ? new GoogleIdentity(credential["valid-test:".Length..], "Tài khoản kiểm thử", "test@example.com", null)
                : null);
    }
}
