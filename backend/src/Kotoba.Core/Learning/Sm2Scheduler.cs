namespace Kotoba.Core.Learning;

public static class Sm2Scheduler
{
    private const double IntervalEaseReduction = 0.5;
    private static readonly TimeOnly ReviewDayStart = new(4, 0);

    public static Schedule Grade(Schedule old, int grade, DateTimeOffset now, TimeZoneInfo zone)
    {
        if (grade is not (0 or 3 or 4 or 5))
            throw new LearningError(400, "INVALID_GRADE", "Hãy chọn Lặp lại, Khó, Tốt hoặc Dễ.");

        var ease = Math.Max(1.3, Math.Round(old.Ease + 0.1 - (5-grade)*(0.08+(5-grade)*0.02), 4));
        // A zero interval marks a card that has yet to receive its first day-based schedule.
        var isNew = old.IntervalDays == 0;
        var retryAt = now.AddMinutes(10);
        if (grade == 0)
            return new(0, isNew ? 0 : 1, ease, retryAt, true);
        if (grade == 3 && (old.Learning || old.Repetitions == 0))
            return old with { DueAt = retryAt, Learning = true };
        if (isNew && grade == 4 && old.Repetitions == 0)
            return new(1, 0, ease, retryAt, true);

        var repetitions = isNew ? 1 : old.Repetitions + 1;
        var multiplier = Math.Max(1.3, old.Ease - IntervalEaseReduction);
        var days = repetitions switch
        {
            1 => 1,
            2 => 3,
            _ => (int)Math.Clamp(Math.Ceiling(old.IntervalDays * multiplier), 1, 36500),
        };
        if (grade == 5 && !isNew)
            days = Math.Min(36500, (int)Math.Ceiling(days * 1.3));

        var local = TimeZoneInfo.ConvertTime(now, zone);
        var reviewDay = DateOnly.FromDateTime(local.DateTime);
        if (TimeOnly.FromDateTime(local.DateTime) < ReviewDayStart)
            reviewDay = reviewDay.AddDays(-1);
        var due = StudyClock.AtLocal(reviewDay.AddDays(days), ReviewDayStart, zone);
        return new(repetitions, days, ease, due, false);
    }
}
