using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using Kotoba.Core.Dictionary;
using Xunit;

namespace Kotoba.Tests;
public sealed class SourceOnlyTests(PostgresFixture fixture):IClassFixture<PostgresFixture>
{
    private static async Task<SearchPage> Search(HttpClient client,string q,string direction="ja-vi",int page=1,int size=20)
        => (await client.GetFromJsonAsync<SearchPage>($"/api/v1/entries?q={Uri.EscapeDataString(q)}&direction={direction}&page={page}&pageSize={size}"))!;
    [Theory]
    [InlineData("にほん","日本")]
    [InlineData("ニホン","日本")]
    [InlineData("日本","日本")]
    [InlineData("うっかり","うっかり")]
    public async Task SearchesRealJapaneseSource(string q,string word){using var c=fixture.Client();Assert.Contains((await Search(c,q)).Items,w=>w.Headword==word);}

    [Fact]
    public async Task EnglishSourceExamplesAndSensePreviewAreLinked()
    {
        using var c=fixture.Client();var hit=(await Search(c,"尋ねる")).Items[0];
        Assert.Null(hit.SummaryVi);Assert.Contains("ask",hit.SummaryEn);
        var entry=(await c.GetFromJsonAsync<EntryDetail>($"/api/v1/entries/{hit.EntryId}"))!;
        Assert.Equal(2,entry.Senses.Length);Assert.All(entry.Senses,s=>Assert.Empty(s.GlossesVi));
        var first=entry.Senses[0];Assert.NotEmpty(first.GlossesEn!);var example=Assert.Single(first.Examples);
        Assert.False(string.IsNullOrEmpty(example.English));Assert.Null(example.Vietnamese);Assert.Equal("source",example.ReviewStatus);
        var preview=(await c.GetFromJsonAsync<CardPreview>($"/api/v1/entries/{entry.EntryId}/senses/{first.Id}/card-preview?exampleId={example.Id}"))!;
        Assert.Equal(example.Id,preview.Example!.Id);Assert.Equal("Chưa có bản dịch tiếng Việt",preview.Back);
        Assert.Equal(HttpStatusCode.BadRequest,(await c.GetAsync($"/api/v1/entries/{entry.EntryId}/senses/{entry.Senses[1].Id}/card-preview?exampleId={example.Id}")).StatusCode);
        Assert.All(entry.Sources,s=>Assert.Contains(s.Name,new[]{"JMdict · EDRDG","KANJIDIC2 · EDRDG"}));
    }
    [Fact]
    public async Task SourceRelationsKanaKanjiAndMissingData()
    {
        using var c=fixture.Client();var high=(await Search(c,"高い")).Items[0];
        var entry=(await c.GetFromJsonAsync<EntryDetail>($"/api/v1/entries/{high.EntryId}"))!;
        Assert.Contains(entry.Senses.SelectMany(s=>s.Relations),r=>r.Kind=="antonym"&&r.Headword=="低い");
        Assert.DoesNotContain(entry.Senses.SelectMany(s=>s.Relations),r=>r.Kind=="synonym");
        var kana=(await Search(c,"うっかり")).Items[0];var detail=(await c.GetFromJsonAsync<EntryDetail>($"/api/v1/entries/{kana.EntryId}"))!;
        Assert.Empty(detail.Kanji);Assert.All(detail.Forms,f=>Assert.Equal("reading",f.Kind));
        var kanji=await c.GetFromJsonAsync<JsonElement>("/api/v1/kanji/亜");Assert.Contains("Á",kanji.GetProperty("hanViet").GetString());
        Assert.NotEmpty(kanji.GetProperty("meaningsEn").EnumerateArray());
        Assert.Equal(HttpStatusCode.NotFound,(await c.GetAsync("/api/v1/kanji/A")).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest,(await c.GetAsync("/api/v1/kanji/日本")).StatusCode);
        Assert.Empty((await Search(c,"Nhật Bản","vi-ja")).Items);
    }
    [Fact]
    public async Task ValidationPaginationAndIdempotentImport()
    {
        using var c=fixture.Client();Assert.Equal(HttpStatusCode.BadRequest,(await c.GetAsync("/api/v1/entries?q=x&direction=ja-vi&pageSize=51")).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest,(await c.GetAsync("/api/v1/entries?q=x&direction=ja-vi&scope=legacy")).StatusCode);
        Assert.Empty((await Search(c,"khong-co-tu-nay-zz","vi-ja")).Items);
        var first=await Search(c,"日",size:1);var second=await Search(c,"日",page:2,size:1);
        Assert.True(first.Total>1);Assert.Equal(first.Total,second.Total);Assert.NotEqual(first.Items[0].EntryId,second.Items[0].EntryId);
        foreach(var file in new[]{"jmdict-entries.json","jmdict-relations.json","kanji.json"})Assert.Contains("skipped",await fixture.Importer.ImportAsync(PostgresFixture.Data(file),false));
        var filePath=Path.GetTempFileName();try{
            var batch=System.Text.Json.Nodes.JsonNode.Parse(await File.ReadAllTextAsync(PostgresFixture.Data("jmdict-entries.json")))!;
            batch["version"]="dry-run-only";batch["entries"]![0]!["senses"]![0]!["glosses"]![0]!["text"]="dry-run-never-persist";
            await File.WriteAllTextAsync(filePath,batch.ToJsonString());await fixture.Importer.ImportAsync(filePath,true);
            Assert.DoesNotContain((await Search(c,"日本")).Items,w=>w.SummaryEn?.Contains("dry-run-never-persist")==true);
        }finally{File.Delete(filePath);}
    }
    private static async Task<HttpResponseMessage> Send(HttpClient c,string url,HttpMethod method,object? body=null)
    {
        var csrf=await c.GetFromJsonAsync<JsonElement>("/api/v1/auth/csrf");using var r=new HttpRequestMessage(method,"/api/v1"+url){Content=JsonContent.Create(body??new{})};
        r.Headers.Add("X-CSRF-TOKEN",csrf.GetProperty("requestToken").GetString());return await c.SendAsync(r);
    }
    [Fact]
    public async Task RealAccountFlowHistoryIsPrivateAndCsrfProtected()
    {
        using var a=fixture.Client();using var b=fixture.Client();
        Assert.Equal(HttpStatusCode.Unauthorized,(await a.GetAsync("/api/v1/history")).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest,(await a.PostAsJsonAsync("/api/v1/auth/google",new{credential="invalid"})).StatusCode);
        (await Send(a,"/auth/google",HttpMethod.Post,new{credential="valid-test:source-user-a"})).EnsureSuccessStatusCode();
        (await Send(b,"/auth/google",HttpMethod.Post,new{credential="valid-test:source-user-b"})).EnsureSuccessStatusCode();
        var id=(await Search(a,"日本")).Items[0].EntryId;
        Assert.Equal(HttpStatusCode.BadRequest,(await a.PostAsJsonAsync($"/api/v1/history/{id}",new{})).StatusCode);
        (await Send(a,$"/history/{id}",HttpMethod.Post)).EnsureSuccessStatusCode();(await Send(a,$"/history/{id}",HttpMethod.Post)).EnsureSuccessStatusCode();
        var history=await a.GetFromJsonAsync<JsonElement>("/api/v1/history");Assert.Equal(1,history.GetArrayLength());Assert.Equal("Chưa có bản dịch tiếng Việt",history[0].GetProperty("detail").GetString());
        Assert.Equal(0,(await b.GetFromJsonAsync<JsonElement>("/api/v1/history")).GetArrayLength());
        (await Send(a,$"/history?entryId={id}",HttpMethod.Delete)).EnsureSuccessStatusCode();Assert.Equal(0,(await a.GetFromJsonAsync<JsonElement>("/api/v1/history")).GetArrayLength());
        (await Send(a,"/auth/logout",HttpMethod.Post)).EnsureSuccessStatusCode();Assert.Equal(HttpStatusCode.Unauthorized,(await a.GetAsync("/api/v1/me")).StatusCode);
    }
}
