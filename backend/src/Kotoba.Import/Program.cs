using Kotoba.Infrastructure.Importing;
using Kotoba.Infrastructure.Persistence;
using Microsoft.EntityFrameworkCore;
using Npgsql;

if (args.Length == 0 || args[0] == "--help")
{
    Console.WriteLine("Kotoba.Import migrate | import <batch.json> [--dry-run]");
    return 0;
}
try
{
    var connection = KotobaDatabaseConnection.Resolve(
        Environment.GetEnvironmentVariable("ConnectionStrings__Kotoba"),
        Environment.GetEnvironmentVariable("DATABASE_URL"));
    if (connection is null)
    {
        Console.Error.WriteLine("Set ConnectionStrings__Kotoba or DATABASE_URL.");
        return 2;
    }

    if (args is ["migrate"])
    {
        var options = new DbContextOptionsBuilder<KotobaDbContext>().UseNpgsql(connection).Options;
        await using var db = new KotobaDbContext(options);
        await db.Database.MigrateAsync();
        Console.WriteLine("Database migrations applied.");
        return 0;
    }
    if (args is ["import", _] or ["import", _, "--dry-run"])
    {
        await using var source = NpgsqlDataSource.Create(connection);
        Console.WriteLine(await new DictionaryImporter(source).ImportAsync(args[1], args.Length == 3));
        if (args.Length == 3) Console.WriteLine("Dry run: changes rolled back.");
        return 0;
    }
    Console.Error.WriteLine("Invalid command. Use --help.");
    return 2;
}
catch (Exception e)
{
    Console.Error.WriteLine(e is PostgresException pg ? $"Import/DB error ({pg.SqlState}): {pg.MessageText}" : e.Message);
    return 1;
}
