using System.Security.Claims;
using Kotoba.Core.Auth;
using Microsoft.AspNetCore.Antiforgery;
using Microsoft.AspNetCore.Authentication;
using Microsoft.AspNetCore.Authentication.Cookies;

namespace Kotoba.Api.Features.Auth;

internal static class AuthEndpoints
{
    internal sealed record GoogleCredential(string? Credential);

    public static void MapAuth(this RouteGroupBuilder api)
    {
        api.MapGet("/auth/csrf", (HttpContext ctx, IAntiforgery anti) =>
            Results.Ok(new { requestToken = anti.GetAndStoreTokens(ctx).RequestToken }));
        api.MapPost("/auth/google", SignIn);
        api.MapGet("/me", Me).RequireAuthorization();
        api.MapPost("/auth/logout", SignOut).RequireAuthorization();
    }

    private static async Task<IResult> SignIn(HttpContext ctx, GoogleCredential input, IAntiforgery anti,
        IGoogleIdentityVerifier verifier, IUserStore users, IConfiguration config, CancellationToken ct)
    {
        if (!await ValidCsrf(ctx, anti)) return ApiError.Result(ctx, 400, "CSRF_INVALID", "Mã bảo vệ yêu cầu không hợp lệ.");
        if (string.IsNullOrWhiteSpace(input.Credential) || input.Credential.Length > 16384)
            return ApiError.Result(ctx, 400, "INVALID_REQUEST", "Thiếu thông tin đăng nhập hợp lệ.");
        if (string.IsNullOrWhiteSpace(config["Google:ClientId"]))
            return ApiError.Result(ctx, 503, "GOOGLE_NOT_CONFIGURED", "Chưa cấu hình đăng nhập Google.");
        GoogleIdentity? identity;
        try { identity = await verifier.VerifyAsync(input.Credential, ct); }
        catch (HttpRequestException) { return ApiError.Result(ctx, 503, "GOOGLE_UNAVAILABLE", "Chưa thể xác minh với Google."); }
        catch (OperationCanceledException) when (!ct.IsCancellationRequested)
        { return ApiError.Result(ctx, 503, "GOOGLE_UNAVAILABLE", "Chưa thể xác minh với Google."); }
        if (identity is null) return ApiError.Result(ctx, 401, "INVALID_GOOGLE_CREDENTIAL", "Google ID token không hợp lệ.");
        var user = await users.SignInAsync(identity, ct);
        var principal = new ClaimsPrincipal(new ClaimsIdentity(
            [new(ClaimTypes.NameIdentifier, user.Id.ToString())], CookieAuthenticationDefaults.AuthenticationScheme));
        await ctx.SignInAsync(CookieAuthenticationDefaults.AuthenticationScheme, principal);
        return Results.Ok(user);
    }

    private static async Task<IResult> Me(HttpContext ctx, IUserStore users, CancellationToken ct)
    {
        if (Guid.TryParse(ctx.User.FindFirstValue(ClaimTypes.NameIdentifier), out var id) &&
            await users.GetAsync(id, ct) is { } user) return Results.Ok(user);
        return ApiError.Result(ctx, 401, "AUTH_REQUIRED", "Phiên đăng nhập không còn hợp lệ.");
    }

    private static async Task<IResult> SignOut(HttpContext ctx, IAntiforgery anti)
    {
        if (!await ValidCsrf(ctx, anti)) return ApiError.Result(ctx, 400, "CSRF_INVALID", "Mã bảo vệ yêu cầu không hợp lệ.");
        await ctx.SignOutAsync(CookieAuthenticationDefaults.AuthenticationScheme);
        return Results.NoContent();
    }

    private static async Task<bool> ValidCsrf(HttpContext ctx, IAntiforgery anti)
    {
        if (!ctx.Request.Headers.ContainsKey("X-CSRF-TOKEN")) return false;
        try { await anti.ValidateRequestAsync(ctx); return true; }
        catch (AntiforgeryValidationException) { return false; }
    }
}
