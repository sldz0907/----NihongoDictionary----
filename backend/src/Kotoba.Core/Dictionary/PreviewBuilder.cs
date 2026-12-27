namespace Kotoba.Core.Dictionary;

public static class PreviewBuilder
{
    public static CardPreview? Build(EntryDetail detail, Sense sense, Guid? writtenId, Guid? readingId, Guid? exampleId)
    {
        var forms = detail.Forms.Where(f =>
            !detail.Forms.Any(other => other.Kind == f.Kind && sense.ApplicableFormIds.Contains(other.Id))
            || sense.ApplicableFormIds.Contains(f.Id)).ToArray();
        var written = forms.Where(f => f.Kind == "written").ToArray();
        var readings = forms.Where(f => f.Kind == "reading").ToArray();
        var hasWritten = detail.Forms.Any(f => f.Kind == "written");
        bool ValidPair(Form w, Form r) => detail.FormReadings.Any(p => p.WrittenFormId == w.Id && p.ReadingFormId == r.Id);
        var selectedReading = readingId is null ? null : readings.FirstOrDefault(r => r.Id == readingId);
        if (readingId is not null && selectedReading is null) return null;
        var front = writtenId is not null
            ? written.FirstOrDefault(f => f.Id == writtenId)
            : written.FirstOrDefault(f => selectedReading is null ? readings.Any(r => ValidPair(f, r)) : ValidPair(f, selectedReading))
                ?? (selectedReading is null ? written.FirstOrDefault() : null);
        if (writtenId is not null && front is null) return null;
        if (front is not null)
        {
            if (selectedReading is not null && !ValidPair(front, selectedReading)) return null;
            selectedReading ??= readings.FirstOrDefault(r => ValidPair(front, r));
            if (selectedReading is null) return null;
        }
        else
        {
            selectedReading ??= readings.FirstOrDefault(r => !hasWritten
                || !detail.FormReadings.Any(p => p.ReadingFormId == r.Id));
            // A kana-only reading can exist alongside other written forms.
            if (selectedReading is null || detail.FormReadings.Any(p => p.ReadingFormId == selectedReading.Id)) return null;
        }
        var example = exampleId is null ? sense.Examples.FirstOrDefault() : sense.Examples.FirstOrDefault(e => e.Id == exampleId);
        if (exampleId is not null && example is null) return null;
        return new(detail.EntryId, sense.Id, front?.Text ?? selectedReading!.Text, selectedReading?.Text,
            sense.GlossesVi.Length > 0 ? string.Join("; ", sense.GlossesVi.Select(g => g.Text).Distinct()) : "Chưa có bản dịch tiếng Việt", example);
    }
}
