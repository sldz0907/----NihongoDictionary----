using Kotoba.Core.Learning;
using Xunit;
namespace Kotoba.Tests;
public sealed class LearningUnitTests
{
    [Fact]
    public void GoodReviewsUseOneThreeAndThenTheReducedMultiplier()
    {
        var now = DateTimeOffset.Parse("2026-12-08T13:00:00Z");
        var zone = StudyValidation.Zone("Asia/Ho_Chi_Minh");
        var initial = new Schedule(0, 0, 2.5, now, false);
        var firstGood = Sm2Scheduler.Grade(initial, 4, now, zone);
        Assert.True(firstGood.Learning);
        Assert.Equal(0, firstGood.IntervalDays);
        Assert.Equal(now.AddMinutes(10), firstGood.DueAt);

        var first = Sm2Scheduler.Grade(firstGood, 4, now, zone);
        Assert.False(first.Learning);
        Assert.Equal(1, first.Repetitions);
        Assert.Equal(1, first.IntervalDays);
        Assert.Equal(DateTimeOffset.Parse("2026-12-08T21:00:00Z"), first.DueAt);

        var second = Sm2Scheduler.Grade(first, 4, first.DueAt, zone);
        Assert.Equal(3, second.IntervalDays);
        Assert.Equal(DateTimeOffset.Parse("2026-12-11T21:00:00Z"), second.DueAt);

        var third = Sm2Scheduler.Grade(second, 4, second.DueAt, zone);
        Assert.Equal(6, third.IntervalDays);
        Assert.Equal(DateTimeOffset.Parse("2026-12-17T21:00:00Z"), third.DueAt);

        var existing = second with { IntervalDays = 6 };
        Assert.Equal(12, Sm2Scheduler.Grade(existing, 4, existing.DueAt, zone).IntervalDays);
    }

    [Fact]
    public void AgainResetsRepetitionsAndRespectsTheEaseFloor()
    {
        var now = DateTimeOffset.Parse("2026-12-08T13:00:00Z");
        var zone = StudyValidation.Zone("Asia/Ho_Chi_Minh");
        var schedule = new Schedule(3, 6, 2.5, now, false);
        for (var i = 0; i < 20; i++)
            schedule = Sm2Scheduler.Grade(schedule, 0, now, zone);

        Assert.Equal(1.3, schedule.Ease);
        Assert.Equal(0, schedule.Repetitions);
        Assert.True(schedule.Learning);
        Assert.Equal(now.AddMinutes(10), schedule.DueAt);
        Assert.False(Sm2Scheduler.Grade(schedule, 4, now, zone).Learning);
        Assert.Throws<LearningError>(() => Sm2Scheduler.Grade(schedule, 6, now, zone));
    }

    [Fact]
    public void HardKeepsNewCardsLearningAndEasySchedulesTheNextStudyDay()
    {
        var now = DateTimeOffset.Parse("2026-12-08T19:00:00Z");
        var zone = StudyValidation.Zone("Asia/Ho_Chi_Minh");
        var card = new Schedule(0, 0, 2.5, now, false);
        var hard = Sm2Scheduler.Grade(card, 3, now, zone);
        Assert.True(hard.Learning);
        Assert.Equal(0, hard.Repetitions);
        Assert.Equal(now.AddMinutes(10), hard.DueAt);
        var firstGood = Sm2Scheduler.Grade(hard, 4, now, zone);
        Assert.True(firstGood.Learning);
        Assert.Equal(now.AddMinutes(10), firstGood.DueAt);

        var hardAfterGood = Sm2Scheduler.Grade(firstGood, 3, now, zone);
        Assert.Equal(1, hardAfterGood.Repetitions);
        Assert.False(Sm2Scheduler.Grade(hardAfterGood, 4, now, zone).Learning);

        var reset = Sm2Scheduler.Grade(firstGood, 0, now, zone);
        Assert.True(Sm2Scheduler.Grade(reset, 4, now, zone).Learning);

        foreach (var step in new[] { card, hard, firstGood })
        {
            var easy = Sm2Scheduler.Grade(step, 5, now, zone);
            Assert.False(easy.Learning);
            Assert.Equal(1, easy.Repetitions);
            Assert.Equal(1, easy.IntervalDays);
            Assert.Equal(DateTimeOffset.Parse("2026-12-08T21:00:00Z"), easy.DueAt);
        }
        Assert.Throws<LearningError>(() => Sm2Scheduler.Grade(card, 2, now, zone));
    }

    [Fact] public void StudyClockUsesLocalDayAndHandlesSpringDstGap(){
        var zone=StudyValidation.Zone("Asia/Ho_Chi_Minh");
        Assert.Equal(new DateOnly(2026,11,24),StudyClock.LocalDate(DateTimeOffset.Parse("2026-11-23T18:00:00Z"),zone));
        var dst=StudyValidation.Zone("America/New_York");var due=StudyClock.AtLocal(new(2026,3,8),new(2,30),dst);
        Assert.Equal(DateTimeOffset.Parse("2026-03-08T07:00:00Z"),due);
    }
    [Theory][InlineData("日本,\"国\"\n語","Nghĩa tiếng Việt")][InlineData("=HYPERLINK(1)","'ghi chú")][InlineData("+test","@SUM(1)")]
    public void CsvRoundTrip(string front,string back){var c=new Card(Guid.NewGuid(),Guid.NewGuid(),front,"にほん",back,"日本へ行く。","Đi Nhật",null,null,0,DateTimeOffset.UtcNow,0,0,2.5,false);var csv=CardCsv.Export([c]);var row=Assert.Single(CardCsv.Parse(csv));Assert.Equal(front,row.Front);Assert.Equal(back,row.Back);Assert.Equal(c.Example,row.Example);}
    [Theory][InlineData("front,back\na,b")][InlineData("front,reading,back,example,translation,entryId,senseId\n\"unclosed")][InlineData("front,reading,back,example,translation,entryId,senseId\na,,b,,,,bad")]
    public void CsvRejectsMalformed(string csv)=>Assert.Throws<LearningError>(()=>CardCsv.Parse(csv));
}
