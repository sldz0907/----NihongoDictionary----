namespace Kotoba.Core.Learning;

public static class StudyClock
{
    public static DateOnly LocalDate(DateTimeOffset now,TimeZoneInfo zone)=>DateOnly.FromDateTime(TimeZoneInfo.ConvertTime(now,zone).DateTime);
    public static DateTimeOffset AtLocal(DateOnly day,TimeOnly time,TimeZoneInfo zone)
    {
        var local=DateTime.SpecifyKind(day.ToDateTime(time),DateTimeKind.Unspecified);
        // Resolve nonexistent local times during daylight-saving jumps by moving forward.
        for(var n=0;zone.IsInvalidTime(local)&&n<180;n++)local=local.AddMinutes(1);
        return new DateTimeOffset(TimeZoneInfo.ConvertTimeToUtc(local,zone),TimeSpan.Zero);
    }
}
