using Kotoba.Api;
using Kotoba.Api.Features.Auth;
using Kotoba.Api.Features.Dictionary;
using Kotoba.Api.Features.Language;
using Kotoba.Core.Auth;
using Kotoba.Core.Dictionary;
using Kotoba.Infrastructure.Auth;
using Kotoba.Infrastructure.Dictionary;
using Kotoba.Infrastructure.Persistence;
using Microsoft.AspNetCore.Authentication.Cookies;
using Microsoft.AspNetCore.DataProtection;
using Microsoft.AspNetCore.Routing;
using Microsoft.AspNetCore.StaticFiles;
using Npgsql;
using Kotoba.Api.Features.Learning;
using Kotoba.Infrastructure.Learning;

var builder = WebApplication.CreateBuilder(args);
var port = builder.Configuration["PORT"];
if (!string.IsNullOrWhiteSpace(port) && string.IsNullOrWhiteSpace(builder.Configuration["urls"]))
{
    if (!int.TryParse(port, out var portNumber) || portNumber is < 1 or > 65535)
        throw new InvalidOperationException("PORT must be a TCP port between 1 and 65535.");
    builder.WebHost.UseUrls($"http://0.0.0.0:{portNumber}");
}

var db = KotobaDatabaseConnection.Resolve(
    builder.Configuration.GetConnectionString("Kotoba"), builder.Configuration["DATABASE_URL"])
    ?? throw new InvalidOperationException("Set ConnectionStrings__Kotoba or DATABASE_URL before starting the API.");
builder.Services.AddSingleton(_ => NpgsqlDataSource.Create(db));
builder.Services.AddSingleton<IDictionaryStore, PostgresDictionaryStore>();
builder.Services.AddSingleton(TimeProvider.System);
builder.Services.AddSingleton<PostgresLearningStore>();
builder.Services.AddSingleton<IUserStore, PostgresUserStore>();
builder.Services.AddSingleton<IGoogleIdentityVerifier>(_ => new GoogleIdentityVerifier(builder.Configuration["Google:ClientId"] ?? ""));
var aiBaseUrl = builder.Configuration["AiService:BaseUrl"]?.Trim();
if (string.IsNullOrWhiteSpace(aiBaseUrl)) aiBaseUrl = "http://127.0.0.1:8001";
var aiConfigured = Uri.TryCreate(aiBaseUrl, UriKind.Absolute, out var aiUri)
    && !aiUri.IsLoopback;
builder.Services.AddHttpClient("AiService", client =>
{
    client.BaseAddress = aiUri ?? new Uri("http://127.0.0.1:8001");
    client.Timeout = TimeSpan.FromSeconds(120);
    client.DefaultRequestHeaders.TryAddWithoutValidation("ngrok-skip-browser-warning", "1");
});
builder.Services.AddHttpClient("GeminiApi", client =>
{
    client.BaseAddress = new Uri("https://generativelanguage.googleapis.com/");
    client.Timeout = TimeSpan.FromSeconds(18);
});
builder.Services.AddSingleton<GeminiTranslationService>();
builder.Services.Configure<RouteHandlerOptions>(o => o.ThrowOnBadRequest = true);
builder.Services.AddAuthentication(CookieAuthenticationDefaults.AuthenticationScheme).AddCookie(o =>
{
    o.Cookie.Name = "kotoba_session";
    o.Cookie.HttpOnly = true;
    o.Cookie.SecurePolicy = CookieSecurePolicy.Always;
    o.Cookie.SameSite = SameSiteMode.Lax;
    o.ExpireTimeSpan = TimeSpan.FromHours(12);
    o.SlidingExpiration = false;
    o.Events.OnRedirectToLogin = c => ApiError.Result(c.HttpContext, 401, "AUTH_REQUIRED", "Vui lòng đăng nhập.").ExecuteAsync(c.HttpContext);
    o.Events.OnRedirectToAccessDenied = c => ApiError.Result(c.HttpContext, 403, "FORBIDDEN", "Không có quyền truy cập.").ExecuteAsync(c.HttpContext);
});
builder.Services.AddAuthorization();
if (builder.Configuration["DataProtection:KeyRingPath"] is { Length: > 0 } keyRingPath)
{
    builder.Services.AddDataProtection()
        .SetApplicationName("Kotoba")
        .PersistKeysToFileSystem(new DirectoryInfo(keyRingPath));
}
builder.Services.AddAntiforgery(o =>
{
    o.HeaderName = "X-CSRF-TOKEN";
    o.Cookie.Name = "kotoba_csrf";
    o.Cookie.HttpOnly = true;
    o.Cookie.SecurePolicy = CookieSecurePolicy.Always;
    o.Cookie.SameSite = SameSiteMode.Strict;
});
var app = builder.Build();
if (builder.Configuration["RENDER"] == "true" || builder.Configuration["KOTOBA_HTTPS_PROXY"] == "true")
{
    // Reverse proxies (Render, Cloudflare Tunnel, ngrok) terminate TLS before proxying HTTP to Kestrel.
    app.Use((context, next) =>
    {
        context.Request.Scheme = "https";
        return next(context);
    });
}
var hasFrontend = app.Environment.WebRootFileProvider.GetFileInfo("index.html").Exists;
var contentTypes = new FileExtensionContentTypeProvider();
contentTypes.Mappings[".onnx"] = "application/octet-stream";
contentTypes.Mappings[".mjs"] = "text/javascript";
contentTypes.Mappings[".wasm"] = "application/wasm";
var frontendFiles = new StaticFileOptions
{
    ContentTypeProvider = contentTypes,
    OnPrepareResponse = file => file.Context.Response.Headers.CacheControl = "no-cache",
};
if (hasFrontend)
{
    app.Use((context, next) =>
    {
        context.Response.Headers["Cross-Origin-Opener-Policy"] = "same-origin-allow-popups";
        context.Response.Headers["Referrer-Policy"] = "strict-origin-when-cross-origin";
        context.Response.Headers["X-Content-Type-Options"] = "nosniff";
        return next(context);
    });
    app.UseStaticFiles(frontendFiles);
}
app.Use(async (context, next) =>
{
    if (context.Request.Path.StartsWithSegments("/api/v1/auth") || context.Request.Path == "/api/v1/me")
        context.Response.Headers.CacheControl = "no-store";
    try { await next(); }
    catch (BadHttpRequestException e) when (!context.Response.HasStarted)
    {
        await ApiError.Result(context, e.StatusCode, "INVALID_REQUEST", "Yêu cầu không hợp lệ.").ExecuteAsync(context);
    }
    catch (OperationCanceledException) when (context.RequestAborted.IsCancellationRequested) { }
    catch (NpgsqlException e) when (!context.Response.HasStarted && e.IsTransient)
    {
        app.Logger.LogWarning("Database unavailable; trace {TraceId}", context.TraceIdentifier);
        await ApiError.Result(context, 503, "DB_UNAVAILABLE", "Cơ sở dữ liệu đang gián đoạn. Hãy thử lại sau ít phút.").ExecuteAsync(context);
    }
    catch (Exception e) when (!context.Response.HasStarted)
    {
        app.Logger.LogError("Request failed: {Type}; trace {TraceId}", e.GetType().Name, context.TraceIdentifier);
        await ApiError.Result(context, 500, "INTERNAL_ERROR", "Máy chủ gặp lỗi. Vui lòng thử lại.").ExecuteAsync(context);
    }
});
app.UseAuthentication();
app.UseAuthorization();
var api = app.MapGroup("/api/v1");
api.MapMethods("/ping", ["GET", "HEAD"], (HttpContext ctx) =>
    HttpMethods.IsHead(ctx.Request.Method) ? Results.Ok() : Results.Ok(new { status = "ok" }));
api.MapMethods("/health", ["GET", "HEAD"], async (HttpContext ctx, NpgsqlDataSource source, CancellationToken ct) =>
{
    try
    {
        await using var command = source.CreateCommand("SELECT to_regclass('dictionary.published_senses') IS NOT NULL AND to_regclass('auth.users') IS NOT NULL AND to_regclass('study.card_schedules') IS NOT NULL");
        command.CommandTimeout = 3;
        if (await command.ExecuteScalarAsync(ct) is true)
            return HttpMethods.IsHead(ctx.Request.Method) ? Results.Ok() : Results.Ok(new { status = "ready" });
    }
    catch (NpgsqlException) { }
    catch (TimeoutException) { }
    return ApiError.Result(ctx, 503, "DB_UNAVAILABLE", "Cơ sở dữ liệu chưa sẵn sàng.");
});
api.MapGet("/health/ai", async (IHttpClientFactory httpFactory, CancellationToken ct) =>
{
    var aiStatus = "unavailable";
    try
    {
        using var aiCts = CancellationTokenSource.CreateLinkedTokenSource(ct);
        aiCts.CancelAfter(TimeSpan.FromSeconds(3));
        var aiClient = httpFactory.CreateClient("AiService");
        using var aiResp = await aiClient.GetAsync("/health", aiCts.Token);
        if (aiResp.IsSuccessStatusCode) aiStatus = "ready";
    }
    catch (Exception) { }
    return Results.Ok(new { status = aiStatus, configured = aiConfigured });
});
api.MapAuth();
api.MapDictionary();
api.MapLanguage();
api.MapHistory();
api.MapLearning();
if (hasFrontend)
{
    app.MapFallback("/api/{**path}", (HttpContext context) =>
        ApiError.Result(context, 404, "NOT_FOUND", "Không tìm thấy đường dẫn API."));
    app.MapFallbackToFile("index.html", frontendFiles);
}
app.Run();

public partial class Program;
