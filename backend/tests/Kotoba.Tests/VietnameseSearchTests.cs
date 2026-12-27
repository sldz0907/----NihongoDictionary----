using System.Net.Http.Json;
using System.Text.Json;
using Kotoba.Core.Dictionary;
using Xunit;

namespace Kotoba.Tests;

public sealed class VietnameseSearchTests(PostgresFixture fixture) : IClassFixture<PostgresFixture>
{
    [Fact]
    public async Task VietnameseLookupMatchesWordsAndRespectsExplicitDiacritics()
    {
        await SeedGlosses();
        using var client = fixture.Client();

        foreach (var query in new[] { "Ăn", "A\u0306n" })
        {
            var page = await Search(client, query);
            Assert.Collection(
                page.Items,
                hit => Assert.Equal(("食べる", "ăn"), (hit.Headword, hit.SummaryVi)),
                hit => Assert.Equal(("食事", "bữa ăn"), (hit.Headword, hit.SummaryVi)));
            Assert.Equal(2, page.Total);
        }

        Assert.Equal("学校", Assert.Single((await Search(client, "truong hoc")).Items).Headword);
        Assert.Equal("案", Assert.Single((await Search(client, "phương án")).Items).Headword);
        Assert.Empty((await Search(client, "xan")).Items);
    }

    [Fact]
    public async Task SuggestionsOnlyMatchPublishedVietnameseWordsAndJapanesePrefixes()
    {
        await SeedGlosses();
        using var client = fixture.Client();

        Assert.Equal("学校", Assert.Single((await Search(client, "trường h", suggest: true)).Items).Headword);
        Assert.Empty((await Search(client, "trường h")).Items);
        Assert.Empty((await Search(client, "ọc", suggest: true)).Items);
        Assert.Empty((await Search(client, "gặ", suggest: true)).Items);

        var suggested = await Search(client, "日本", direction: "ja-vi", suggest: true);
        Assert.Equal(new[] { "日本", "日本語" }, suggested.Items.Select(hit => hit.Headword));
        var results = await Search(client, "日本", direction: "ja-vi");
        Assert.Equal(new[] { "日本", "日本語", "全日本" }, results.Items.Select(hit => hit.Headword));

        var incomplete = await Search(client, "に", direction: "ja-vi", suggest: true, completion: "にほ");
        Assert.Equal(new[] { "日本", "日本語" }, incomplete.Items.Select(hit => hit.Headword));
    }

    [Fact]
    public async Task MuRiIsFoundByVietnameseSpellingAndAsASuggestion()
    {
        await SeedGlosses();
        using var client = fixture.Client();

        foreach (var direction in new[] { "vi-ja", "ja-vi" })
        {
            foreach (var query in new[] { "vô lí", "VÔ LÝ", "vo li", "vo ly" })
            {
                var result = Assert.Single((await Search(client, query, direction)).Items);
                Assert.Equal(("無理", "むり", "không thể; quá sức"), (result.Headword, result.Reading, result.SummaryVi));
            }

            var suggestion = Assert.Single((await Search(client, "vô lí", direction, suggest: true)).Items);
            Assert.Equal("無理", suggestion.Headword);
            Assert.DoesNotContain((await Search(client, "vô lí khác", direction)).Items, result => result.Headword == "無理");
        }
    }

    private static async Task<SearchPage> Search(
        HttpClient client, string query, string direction = "vi-ja", bool suggest = false, string? completion = null) =>
        (await client.GetFromJsonAsync<SearchPage>(
            $"/api/v1/entries?q={Uri.EscapeDataString(query)}&direction={direction}&suggest={suggest}" +
            (completion is null ? "" : $"&completion={Uri.EscapeDataString(completion)}")))!;

    private async Task SeedGlosses()
    {
        // The test fixture owns a separate PostgreSQL database. Only this batch
        // adds Vietnamese glosses; the shared JMdict fixture remains source-only.
        var entries = new[]
        {
            NewEntry("1358280", "食べる", "たべる", "to eat", "ăn"),
            NewEntry("1555300", "緑", "みどり", "green", "màu xanh lá cây"),
            NewEntry("search-test-muri", "無理", "むり", "impossible", "không thể; quá sức"),
            NewEntry("1220210", "机", "つくえ", "desk", "bàn"),
            NewEntry("1153930", "安全", "あんぜん", "safety", "an toàn"),
            NewEntry("1154770", "案", "あん", "idea; plan", "ý tưởng; phương án"),
            NewEntry("1610640", "齧る", "かじる", "to gnaw", "ăn; gặm", published: false),
            NewEntry("1464530", "日本語", "にほんご", "Japanese (language)", "tiếng Nhật"),
            NewEntry("1957310", "全日本", "ぜんにほん", "all of Japan", "toàn Nhật Bản")
        };
        var batch = new
        {
            source = "jmdict",
            version = "test-vi-word-boundaries",
            sources = Array.Empty<object>(),
            entries
        };
        var path = Path.GetTempFileName();
        try
        {
            await File.WriteAllTextAsync(path, JsonSerializer.Serialize(batch));
            await fixture.Importer.ImportAsync(path, false);
        }
        finally
        {
            File.Delete(path);
        }

        foreach (var (entry, translation) in new[] { ("1206730", "trường học"), ("1358490", "bữa ăn") })
        {
            await using var cmd = fixture.Db.CreateCommand("""
                INSERT INTO dictionary.sense_glosses
                    (id, sense_id, source_id, lang, text, lookup_key, display_order, is_published)
                SELECT @id, s.id, e.source_id, 'vi', @text, @lookup, 0, true
                FROM dictionary.entry_senses s
                JOIN dictionary.entries e ON e.id = s.entry_id
                JOIN dictionary.sources src ON src.id = e.source_id
                WHERE src.code = 'jmdict' AND e.external_key = @entry AND s.display_order = 0
                ON CONFLICT DO NOTHING
                """);
            cmd.Parameters.AddWithValue("id", Guid.NewGuid());
            cmd.Parameters.AddWithValue("text", translation);
            cmd.Parameters.AddWithValue("lookup", LookupText.Vietnamese(translation));
            cmd.Parameters.AddWithValue("entry", entry);
            await cmd.ExecuteNonQueryAsync();
        }
    }

    private static object NewEntry(
        string key, string headword, string reading, string english, string vietnamese, bool published = true) => new
    {
        key,
        forms = new[] { new { kind = "written", text = headword }, new { kind = "reading", text = reading } },
        pairs = new[] { new[] { headword, reading } },
        senses = new[]
        {
            new
            {
                key = "search-test",
                glosses = new[]
                {
                    new { lang = "en", text = english, published = false },
                    new { lang = "vi", text = vietnamese, published }
                }
            }
        }
    };
}
