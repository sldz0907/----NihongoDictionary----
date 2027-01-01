using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using Kotoba.Core.Dictionary;
using Kotoba.Core.Learning;
using Kotoba.Infrastructure.Learning;
using Xunit;
namespace Kotoba.Tests;
public sealed class LearningApiTests(PostgresFixture fixture):IClassFixture<PostgresFixture>
{
    [Fact] public async Task EmptyStatsAndStreakAreReadable(){var store=new PostgresLearningStore(fixture.Db,new Kotoba.Infrastructure.Dictionary.PostgresDictionaryStore(fixture.Db),TimeProvider.System);var stats=await store.Stats(Guid.NewGuid(),default);Assert.Equal(0,stats.GetProperty("due").GetInt32());Assert.Equal(0,stats.GetProperty("streak").GetInt32());}
    [Fact]
    public async Task ReviewQueueUsesLearnAheadAndDoesNotWaitForShortRetries()
    {
        using var client = await Login();
        var deck = await Deck(client, "Ôn theo ngày");
        var card = await Add(client, deck);
        var other = await Add(client, deck, new CardInput("学校", "がっこう", "trường học", null, null));
        var user = (await client.GetFromJsonAsync<JsonElement>("/api/v1/me")).GetProperty("id").GetGuid();
        var clock = new Clock(new DateTimeOffset(DateTime.UtcNow.Date.AddDays(1).AddHours(12), TimeSpan.Zero));
        var store = new PostgresLearningStore(fixture.Db, new Kotoba.Infrastructure.Dictionary.PostgresDictionaryStore(fixture.Db), clock);

        var fail = await store.Review(user, card.Id, new(0, card.Version, Guid.NewGuid(), true), default);
        Assert.True(fail.Schedule.Learning);
        Assert.Equal(clock.Now.AddMinutes(10), fail.Schedule.DueAt);
        Assert.Equal(other.Id, (await store.Due(user, deck, default, card.Id))[0].Id);
        var easy = await store.Review(user, other.Id, new(5, other.Version, Guid.NewGuid(), true), default);
        Assert.False(easy.Schedule.Learning);
        Assert.Equal(1, easy.Schedule.IntervalDays);
        Assert.Equal(card.Id, Assert.Single(await store.Due(user, deck, default, card.Id)).Id);

        await using (var cmd = fixture.Db.CreateCommand("UPDATE study.card_schedules SET due_at=@due WHERE card_id=@card"))
        {
            cmd.Parameters.AddWithValue("due", clock.Now.AddMinutes(21));
            cmd.Parameters.AddWithValue("card", card.Id);
            await cmd.ExecuteNonQueryAsync();
        }
        Assert.Empty(await store.Due(user, deck, default));
        await Assert.ThrowsAsync<LearningError>(() => store.Review(user, card.Id, new(3, fail.Version, Guid.NewGuid(), true), default));
        clock.Now = clock.Now.AddMinutes(1);
        var hard = await store.Review(user, card.Id, new(3, fail.Version, Guid.NewGuid(), true), default);
        Assert.True(hard.Schedule.Learning);
        Assert.Equal(hard.Version, Assert.Single(await store.Due(user, deck, default)).Version);

        var firstGood = await store.Review(user, card.Id, new(4, hard.Version, Guid.NewGuid(), true), default);
        Assert.True(firstGood.Schedule.Learning);
        var retry = Assert.Single(await store.Due(user, deck, default, card.Id));
        Assert.Equal(card.Id, retry.Id);
        Assert.Equal(firstGood.Version, retry.Version);

        var good = await store.Review(user, retry.Id, new(4, retry.Version, Guid.NewGuid(), true), default);
        Assert.False(good.Schedule.Learning);
        Assert.Equal(1, good.Schedule.IntervalDays);
        Assert.Empty(await store.Due(user, deck, default));
        Assert.Equal(5, (await store.Stats(user, default, deck)).GetProperty("reviewedToday").GetInt32());
        clock.Now = good.Schedule.DueAt;
        var next = Assert.Single(await store.Due(user, deck, default), candidate => candidate.Id == card.Id);
        Assert.Equal(card.Id, next.Id);
        var secondGood = await store.Review(user, next.Id, new(4, next.Version, Guid.NewGuid(), true), default);
        Assert.Equal(3, secondGood.Schedule.IntervalDays);
        Assert.Equal(clock.Now.AddDays(3), secondGood.Schedule.DueAt);
        Assert.DoesNotContain(await store.Due(user, deck, default), candidate => candidate.Id == card.Id);
    }
    static async Task<HttpResponseMessage> Send(HttpClient c,string path,HttpMethod method,object body){var csrf=await c.GetFromJsonAsync<JsonElement>("/api/v1/auth/csrf");using var msg=new HttpRequestMessage(method,"/api/v1/learning"+path){Content=JsonContent.Create(body)};msg.Headers.Add("X-CSRF-TOKEN",csrf.GetProperty("requestToken").GetString());return await c.SendAsync(msg);}
    async Task<HttpClient> Login(){var c=fixture.Client();var csrf=await c.GetFromJsonAsync<JsonElement>("/api/v1/auth/csrf");using var msg=new HttpRequestMessage(HttpMethod.Post,"/api/v1/auth/google"){Content=JsonContent.Create(new{credential="valid-test:"+Guid.NewGuid()})};msg.Headers.Add("X-CSRF-TOKEN",csrf.GetProperty("requestToken").GetString());(await c.SendAsync(msg)).EnsureSuccessStatusCode();return c;}
    static async Task<Guid> Deck(HttpClient c,string name){var r=await Send(c,"/decks",HttpMethod.Post,new DeckInput(name,"説明"));r.EnsureSuccessStatusCode();return(await r.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("id").GetGuid();}
    static async Task<Card> Add(HttpClient c,Guid deck,CardInput? input=null){var r=await Send(c,$"/decks/{deck}/cards",HttpMethod.Post,input??new CardInput("日本","にほん","Japan","日本へ行く。","Go to Japan"));r.EnsureSuccessStatusCode();return(await r.Content.ReadFromJsonAsync<Card>())!;}
    [Fact] public async Task OwnershipDuplicateCrudCsvAndCascade(){
        using var a=await Login();using var b=await Login();var deck=await Deck(a,"Từ mới");var card=await Add(a,deck);
        Assert.Equal(HttpStatusCode.BadRequest,(await a.PostAsJsonAsync("/api/v1/learning/decks",new DeckInput("CSRF",null))).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound,(await b.GetAsync($"/api/v1/learning/decks/{deck}/cards")).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound,(await Send(b,$"/cards/{card.Id}",HttpMethod.Delete,new{})).StatusCode);
        Assert.Equal(HttpStatusCode.Conflict,(await Send(a,$"/decks/{deck}/cards",HttpMethod.Post,new CardInput("日本","にほん","Japan","日本へ行く。","Go to Japan"))).StatusCode);
        var csv=(await a.GetFromJsonAsync<JsonElement>($"/api/v1/learning/decks/{deck}/export")).GetProperty("csv").GetString()!;
        var copy=await Deck(a,"Bản sao");var imported=await Send(a,$"/decks/{copy}/import",HttpMethod.Post,new{csv});imported.EnsureSuccessStatusCode();Assert.Equal(1,(await imported.Content.ReadFromJsonAsync<CsvImportResult>())!.Imported);
        var repeat=await Send(a,$"/decks/{copy}/import",HttpMethod.Post,new{csv});Assert.Equal(1,(await repeat.Content.ReadFromJsonAsync<CsvImportResult>())!.Skipped);
        Assert.Equal(HttpStatusCode.BadRequest,(await Send(a,$"/decks/{copy}/import",HttpMethod.Post,new{csv=csv+"bad,row\n"})).StatusCode);
        Assert.Single((await a.GetFromJsonAsync<Card[]>($"/api/v1/learning/decks/{copy}/cards"))!);
        var changed=await Send(a,$"/cards/{card.Id}",HttpMethod.Put,new{deckId=copy,card=new CardInput("学校","がっこう","school",null,null,Version:card.Version)});changed.EnsureSuccessStatusCode();
        Assert.Equal(HttpStatusCode.Conflict,(await Send(a,$"/cards/{card.Id}",HttpMethod.Put,new{deckId=copy,card=new CardInput("学校","がっこう","school",null,null,Version:card.Version)})).StatusCode);
        (await Send(a,$"/decks/{copy}",HttpMethod.Delete,new{})).EnsureSuccessStatusCode();Assert.Empty((await a.GetFromJsonAsync<Card[]>("/api/v1/learning/due"))!);
    }
    [Fact] public async Task DictionarySnapshotAndReviewReplayConflict(){
        using var a=await Login();var deck=await Deck(a,"JMdict");var search=(await a.GetFromJsonAsync<SearchPage>("/api/v1/entries?q=尋ねる&direction=ja-vi"))!;var entry=(await a.GetFromJsonAsync<EntryDetail>($"/api/v1/entries/{search.Items[0].EntryId}"))!;var sense=entry.Senses[0];
        var card=await Add(a,deck,new("尋ねる","たずねる","to ask",sense.Examples[0].Japanese,sense.Examples[0].English,entry.EntryId,sense.Id,sense.Examples[0].Id));
        await using(var q=fixture.Db.CreateCommand("SELECT source_snapshot::text FROM study.cards WHERE id=@id")){q.Parameters.AddWithValue("id",card.Id);Assert.Contains("JMdict",(string)(await q.ExecuteScalarAsync())!);}
        Assert.Equal(HttpStatusCode.BadRequest,(await Send(a,$"/cards/{card.Id}/review",HttpMethod.Post,new ReviewInput(4,0,Guid.NewGuid(),false))).StatusCode);
        var request=new ReviewInput(4,card.Version,Guid.NewGuid(),true);var responses=await Task.WhenAll(Send(a,$"/cards/{card.Id}/review",HttpMethod.Post,request),Send(a,$"/cards/{card.Id}/review",HttpMethod.Post,request));
        Assert.All(responses,r=>r.EnsureSuccessStatusCode());var results=await Task.WhenAll(responses.Select(r=>r.Content.ReadFromJsonAsync<ReviewResult>()));Assert.Single(results,r=>r!.Replayed);
        Assert.Equal(HttpStatusCode.Conflict,(await Send(a,$"/cards/{card.Id}/review",HttpMethod.Post,request with{RequestId=Guid.NewGuid()})).StatusCode);
        await using (var check = fixture.Db.CreateCommand("SELECT count(*) FROM study.review_logs WHERE card_id=@card"))
        {
            check.Parameters.AddWithValue("card",card.Id);
            Assert.Equal(0L,(long)(await check.ExecuteScalarAsync())!);
        }
        Assert.Equal(1,(await a.GetFromJsonAsync<JsonElement>("/api/v1/learning/stats")).GetProperty("reviewedToday").GetInt32());
        var pending = Assert.Single((await a.GetFromJsonAsync<Card[]>("/api/v1/learning/due"))!);
        Assert.Equal(card.Id, pending.Id);
        Assert.True(pending.Learning);
    }
    sealed class Clock(DateTimeOffset now):TimeProvider{public DateTimeOffset Now=now;public override DateTimeOffset GetUtcNow()=>Now;}
    [Fact]
    public async Task RemindersAndPushRoutesAreGoneButReviewStillUsesSavedTimeZone()
    {
        using var client = await Login();
        var user = (await client.GetFromJsonAsync<JsonElement>("/api/v1/me")).GetProperty("id").GetGuid();
        await using (var cmd = fixture.Db.CreateCommand(
            "INSERT INTO study.reminder_settings(user_id, time_zone) VALUES(@user, 'UTC')"))
        {
            cmd.Parameters.AddWithValue("user", user);
            await cmd.ExecuteNonQueryAsync();
        }

        foreach (var path in new[] { "/reminders", "/reminders/history", "/push/key" })
            Assert.Equal(HttpStatusCode.NotFound, (await client.GetAsync("/api/v1/learning" + path)).StatusCode);

        foreach (var path in new[] { "/push/subscribe", "/push/unsubscribe" })
            Assert.Equal(HttpStatusCode.NotFound, (await Send(client, path, HttpMethod.Post, new {})).StatusCode);

        Assert.Equal(HttpStatusCode.NotFound, (await Send(client, "/reminders", HttpMethod.Put, new {})).StatusCode);
        var stats = await client.GetFromJsonAsync<JsonElement>("/api/v1/learning/stats");
        Assert.Equal("UTC", stats.GetProperty("timeZone").GetString());
    }
    [Fact]
    public async Task GrammarCardRoundTripsSlugAndRejectsDuplicates()
    {
        using var client = await Login();
        var deck = await Deck(client, "Ngữ pháp N4");
        var input = new CardInput(
            "〜なければならない",
            "N4 · V(ない) bỏ い + ければならない",
            "Phải làm gì\nDiễn tả nghĩa vụ bắt buộc.",
            "薬を飲まなければならない。",
            "Tôi phải uống thuốc.",
            GrammarSlug: "nakereba-naranai");
        var saved = await Add(client, deck, input);
        Assert.Equal("nakereba-naranai", saved.GrammarSlug);
        Assert.Equal(HttpStatusCode.Conflict, (await Send(client, $"/decks/{deck}/cards", HttpMethod.Post, input)).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, (await Send(client, $"/decks/{deck}/cards", HttpMethod.Post, input with { EntryId = Guid.NewGuid(), SenseId = Guid.NewGuid() })).StatusCode);
        var fetched = Assert.Single((await client.GetFromJsonAsync<Card[]>($"/api/v1/learning/decks/{deck}/cards"))!);
        Assert.Equal("nakereba-naranai", fetched.GrammarSlug);
        var edited = await Send(client, $"/cards/{saved.Id}", HttpMethod.Put, new { deckId = deck, card = input with { Back = "Bắt buộc phải làm gì", Version = saved.Version } });
        edited.EnsureSuccessStatusCode();
        var updated = (await edited.Content.ReadFromJsonAsync<Card>())!;
        Assert.Equal("nakereba-naranai", updated.GrammarSlug);
        Assert.Equal(HttpStatusCode.Conflict, (await Send(client, $"/decks/{deck}/cards", HttpMethod.Post, input with { Back = "Nghĩa khác" })).StatusCode);
    }
}
