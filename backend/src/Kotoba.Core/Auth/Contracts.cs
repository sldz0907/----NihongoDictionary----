namespace Kotoba.Core.Auth;
public sealed record GoogleIdentity(string Subject, string DisplayName, string? Email, string? AvatarUrl);
public sealed record UserProfile(Guid Id, string DisplayName, string? Email, string? AvatarUrl);
public interface IGoogleIdentityVerifier { Task<GoogleIdentity?> VerifyAsync(string credential, CancellationToken ct); }
public interface IUserStore
{
    Task<UserProfile> SignInAsync(GoogleIdentity identity, CancellationToken ct);
    Task<UserProfile?> GetAsync(Guid id, CancellationToken ct);
}
