using System.Text;
using Google.Apis.Auth;
using Kotoba.Core.Auth;

namespace Kotoba.Infrastructure.Auth;

public sealed class GoogleIdentityVerifier(string clientId) : IGoogleIdentityVerifier
{
    public async Task<GoogleIdentity?> VerifyAsync(string credential, CancellationToken ct)
    {
        if (string.IsNullOrWhiteSpace(clientId)) throw new InvalidOperationException("Google login is not configured.");
        try
        {
            var claims = await GoogleJsonWebSignature.ValidateAsync(credential, new() { Audience = [clientId] }).WaitAsync(ct);
            if (string.IsNullOrWhiteSpace(claims.Subject) || claims.Subject.Length > 255) return null;
            var name = string.IsNullOrWhiteSpace(claims.Name) ? "Người dùng Google" : claims.Name;
            var email = claims.EmailVerified && claims.Email?.Length <= 320 ? claims.Email : null;
            var picture = Uri.TryCreate(claims.Picture, UriKind.Absolute, out var avatar) && avatar.Scheme == "https"
                ? avatar.AbsoluteUri : null;
            return new(claims.Subject, string.Concat(name.EnumerateRunes().Take(100)), email, picture);
        }
        catch (InvalidJwtException) { return null; }
        catch (FormatException) { return null; }
        catch (System.Text.Json.JsonException) { return null; }
        catch (Newtonsoft.Json.JsonException) { return null; }
    }
}
