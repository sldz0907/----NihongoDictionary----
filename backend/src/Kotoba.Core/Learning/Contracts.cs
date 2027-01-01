namespace Kotoba.Core.Learning;

public sealed class LearningError(int status,string code,string message):Exception(message)
{
    public int Status { get; }=status;
    public string Code { get; }=code;
}
public sealed record DeckInput(string Name,string? Description);
public sealed record Deck(Guid Id,string Name,string Description,int Cards,int Due,DateTimeOffset CreatedAt);
public sealed record CardInput(string Front,string? Reading,string Back,string? Example,string? Translation,
    Guid? EntryId=null,Guid? SenseId=null,Guid? ExampleId=null,Guid? WrittenFormId=null,Guid? ReadingFormId=null,long? Version=null,string? GrammarSlug=null);
public sealed record Card(Guid Id,Guid DeckId,string Front,string Reading,string Back,string Example,string Translation,
    Guid? EntryId,Guid? SenseId,long Version,DateTimeOffset DueAt,int Repetitions,int IntervalDays,double Ease,bool Learning,string? GrammarSlug=null);
public sealed record ReviewInput(int Grade,long Version,Guid RequestId,bool Revealed);
public sealed record Schedule(int Repetitions,int IntervalDays,double Ease,DateTimeOffset DueAt,bool Learning);
public sealed record ReviewResult(Guid CardId,int Grade,long Version,Schedule Schedule,bool Replayed=false);
public sealed record CsvCard(string Front,string Reading,string Back,string Example,string Translation,Guid? EntryId,Guid? SenseId);
public sealed record CsvImportResult(int Imported,int Skipped);

public static class StudyValidation
{
    public static string Required(string? value,int max,string field)
    {
        value=value?.Trim();if(string.IsNullOrWhiteSpace(value)||value.Length>max)throw new LearningError(400,"INVALID_INPUT",$"{field} cần từ 1 đến {max} ký tự.");return value;
    }
    public static string Optional(string? value,int max,string field)
    {
        value=value?.Trim()??"";if(value.Length>max)throw new LearningError(400,"INVALID_INPUT",$"{field} tối đa {max} ký tự.");return value;
    }
    public static TimeZoneInfo Zone(string id)
    {
        try { if(string.IsNullOrWhiteSpace(id)||id.Length>100)throw new TimeZoneNotFoundException();return TimeZoneInfo.FindSystemTimeZoneById(id); }
        catch(Exception e) when(e is TimeZoneNotFoundException or InvalidTimeZoneException){throw new LearningError(400,"INVALID_TIMEZONE","Múi giờ không hợp lệ.");}
    }
}
