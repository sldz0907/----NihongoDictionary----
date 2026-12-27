using Microsoft.EntityFrameworkCore;

namespace Kotoba.Infrastructure.Persistence;

// SQL-first read models. EF Core owns schema versioning; dictionary queries are explicit SQL.
public sealed class KotobaDbContext(DbContextOptions<KotobaDbContext> options) : DbContext(options);
