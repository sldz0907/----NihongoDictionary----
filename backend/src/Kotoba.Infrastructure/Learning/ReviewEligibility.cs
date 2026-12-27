namespace Kotoba.Infrastructure.Learning;

internal static class ReviewEligibility
{
    private const int LearnAheadLimitMinutes = 20;

    internal const string Sql = "(s.due_at <= @now OR (s.learning AND s.due_at <= @learnAhead))";

    internal static DateTimeOffset Cutoff(DateTimeOffset now) => now.AddMinutes(LearnAheadLimitMinutes);

    internal static bool Includes(DateTimeOffset due, bool learning, DateTimeOffset now) =>
        due <= now || (learning && due <= Cutoff(now));
}
