namespace Kotoba.Core.Dictionary;

public sealed record SearchItem(Guid EntryId, string Headword, string? Reading, string? SummaryVi, Guid[] MatchedSenseIds, string? SummaryEn = null, string? HanViet = null);
public sealed record SearchPage(SearchItem[] Items, int Page, int PageSize, long Total);
public sealed record Form(Guid Id, string Kind, string Text);
public sealed record FormReading(Guid WrittenFormId, Guid ReadingFormId);
public sealed record Gloss(string Text, Guid SourceId);
public sealed record Example(Guid Id, string Japanese, string? Vietnamese, Guid SourceId, string? English = null, string ReviewStatus = "unreviewed");
public sealed record Relation(Guid EntryId, Guid SenseId, string Headword, string Kind, string? Note, Guid SourceId);
public sealed record Sense(Guid Id, string[] PartOfSpeech, string? Note, Guid[] ApplicableFormIds,
    Gloss[] GlossesVi, Example[] Examples, Relation[] Relations, Gloss[]? GlossesEn = null, System.Text.Json.JsonElement Metadata = default);
public sealed record Kanji(Guid FormId, int Position, string Character, string? HanViet, string[] MeaningsVi,
    string[] OnReadings, string[] KunReadings, int? StrokeCount, Guid SourceId);
public sealed record Source(Guid Id, string Name, string? Url, string? LicenseLabel, string Attribution);
public sealed record EntryDetail(Guid EntryId, Form[] Forms, FormReading[] FormReadings, Sense[] Senses, Kanji[] Kanji, Source[] Sources);
public sealed record CardPreview(Guid EntryId, Guid SenseId, string Front, string? Reading, string Back, Example? Example);

public interface IDictionaryStore
{
    Task<SearchPage> SearchAsync(string key, string direction, int page, int pageSize, CancellationToken ct,
        string original = "", string scope = "all", bool suggest = false, string[]? prefixes = null);
    Task<EntryDetail?> GetAsync(Guid id, CancellationToken ct);
    Task<System.Text.Json.JsonElement?> GetKanjiAsync(string character, CancellationToken ct);
}
