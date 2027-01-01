using System.Net.Http.Headers;
using System.Text;
using System.Text.Json;
using System.Text.Json.Nodes;
using System.Text.RegularExpressions;
using Npgsql;

namespace Kotoba.Api.Features.Language;

internal static partial class LanguageEndpoints
{
    private const long MaxOcrUploadBytes = 15 * 1024 * 1024;

    [GeneratedRegex(@"[\u0300-\u036f]")]
    private static partial Regex CombiningMarks();

    public static void MapLanguage(this RouteGroupBuilder api)
    {
        api.MapGet("/grammar", GetGrammar);
        api.MapGet("/grammar/{slug}", GetGrammarBySlug);
        api.MapPost("/language/translate", Translate).DisableAntiforgery();
        api.MapPost("/language/ocr", Ocr).DisableAntiforgery();
        api.MapPost("/language/analyze", Analyze).DisableAntiforgery();
    }

    private static string FoldGrammarQuery(string value)
    {
        var decomposed = value.Normalize(NormalizationForm.FormD);
        var stripped = CombiningMarks().Replace(decomposed, "");
        return stripped.ToLowerInvariant().Replace('đ', 'd').Replace("~", "").Replace("〜", "").Replace("～", "").Trim();
    }

    private static async Task<IResult> GetGrammar(
        HttpContext ctx,
        NpgsqlDataSource source,
        CancellationToken ct,
        string? q = null,
        string? kana = null,
        string? level = null,
        int? page = null,
        int? pageSize = null)
    {
        var raw = q?.Trim() ?? "";
        var folded = string.IsNullOrWhiteSpace(raw) ? "" : FoldGrammarQuery(raw);
        var rawKana = kana?.Trim() ?? "";
        var foldedKana = string.IsNullOrWhiteSpace(rawKana) ? "" : FoldGrammarQuery(rawKana);
        var levelFilter = string.IsNullOrWhiteSpace(level) ? "" : level.Trim();
        var usePaging = page.HasValue || pageSize.HasValue;
        var resolvedPage = Math.Max(1, page ?? 1);
        var resolvedSize = Math.Clamp(pageSize ?? 10, 1, 50);
        var offset = (resolvedPage - 1) * resolvedSize;
        try
        {
            const string filterSql = """
                WHERE (@level = '' OR level = @level)
                  AND (
                    (@q = '' AND @kana = '')
                    OR (@q <> '' AND (search_text ILIKE '%' || @q || '%' OR title ILIKE '%' || @raw || '%' OR meaning ILIKE '%' || @raw || '%'))
                    OR (@kana <> '' AND (search_text ILIKE '%' || @kana || '%' OR title ILIKE '%' || @rawKana || '%'))
                  )
                """;
            var sql = usePaging
                ? $"""
                WITH filtered AS (
                    SELECT id, slug, level, title, meaning, structure, note, pattern, examples, sort_order,
                        CASE
                            WHEN @q = '' AND @kana = '' THEN 0
                            WHEN lower(regexp_replace(title, '[~〜～\s　]', '', 'g')) = lower(regexp_replace(@raw, '[~〜～\s　]', '', 'g'))
                              OR (@rawKana <> '' AND lower(regexp_replace(title, '[~〜～\s　]', '', 'g')) = lower(regexp_replace(@rawKana, '[~〜～\s　]', '', 'g'))) THEN 0
                            WHEN title ILIKE '%' || @raw || '%'
                              OR (@rawKana <> '' AND title ILIKE '%' || @rawKana || '%') THEN 1
                            WHEN meaning ILIKE '%' || @raw || '%'
                              OR search_text ILIKE '%' || @q || '%' THEN 2
                            ELSE 3
                        END AS rank
                    FROM dictionary.grammar_points
                    {filterSql}
                ),
                paged AS (
                    SELECT * FROM filtered
                    ORDER BY rank, sort_order, id
                    LIMIT @size OFFSET @offset
                )
                SELECT jsonb_build_object(
                    'items', COALESCE((
                        SELECT jsonb_agg(
                            jsonb_build_object(
                                'id', slug,
                                'level', level,
                                'title', title,
                                'meaning', meaning,
                                'structure', structure,
                                'note', note,
                                'pattern', pattern,
                                'examples', examples
                            ) ORDER BY rank, sort_order, id
                        ) FROM paged
                    ), '[]'::jsonb),
                    'total', (SELECT count(*) FROM filtered),
                    'page', @page,
                    'pageSize', @size
                )::text;
                """
                : $"""
                WITH filtered AS (
                    SELECT id, slug, level, title, meaning, structure, note, pattern, examples, sort_order,
                        CASE
                            WHEN @q = '' AND @kana = '' THEN 0
                            WHEN lower(regexp_replace(title, '[~〜～\s　]', '', 'g')) = lower(regexp_replace(@raw, '[~〜～\s　]', '', 'g'))
                              OR (@rawKana <> '' AND lower(regexp_replace(title, '[~〜～\s　]', '', 'g')) = lower(regexp_replace(@rawKana, '[~〜～\s　]', '', 'g'))) THEN 0
                            WHEN title ILIKE '%' || @raw || '%'
                              OR (@rawKana <> '' AND title ILIKE '%' || @rawKana || '%') THEN 1
                            WHEN meaning ILIKE '%' || @raw || '%'
                              OR search_text ILIKE '%' || @q || '%' THEN 2
                            ELSE 3
                        END AS rank
                    FROM dictionary.grammar_points
                    {filterSql}
                )
                SELECT jsonb_build_object(
                    'items', COALESCE((
                        SELECT jsonb_agg(
                            jsonb_build_object(
                                'id', slug,
                                'level', level,
                                'title', title,
                                'meaning', meaning,
                                'structure', structure,
                                'note', note,
                                'pattern', pattern,
                                'examples', examples
                            ) ORDER BY rank, sort_order, id
                        ) FROM filtered
                    ), '[]'::jsonb),
                    'total', (SELECT count(*) FROM filtered)
                )::text;
                """;
            await using var cmd = source.CreateCommand(sql);
            cmd.Parameters.AddWithValue("level", levelFilter);
            cmd.Parameters.AddWithValue("q", folded);
            cmd.Parameters.AddWithValue("raw", raw);
            cmd.Parameters.AddWithValue("kana", foldedKana);
            cmd.Parameters.AddWithValue("rawKana", rawKana);
            if (usePaging)
            {
                cmd.Parameters.AddWithValue("page", resolvedPage);
                cmd.Parameters.AddWithValue("size", resolvedSize);
                cmd.Parameters.AddWithValue("offset", offset);
            }
            var json = (string?)await cmd.ExecuteScalarAsync(ct) ?? """{"items":[],"total":0}""";
            return Results.Content(json, "application/json; charset=utf-8");
        }
        catch (PostgresException e) when (e.SqlState == "42P01")
        {
            return ApiError.Result(ctx, 503, "GRAMMAR_UNAVAILABLE", "Kho ngữ pháp chưa được khởi tạo.");
        }
    }

    private static async Task<IResult> GetGrammarBySlug(
        string slug,
        HttpContext ctx,
        NpgsqlDataSource source,
        CancellationToken ct)
    {
        if (string.IsNullOrWhiteSpace(slug) || slug.Length > 120)
            return ApiError.Result(ctx, 400, "INVALID_REQUEST", "Mã ngữ pháp không hợp lệ.");
        try
        {
            const string sql = """
                SELECT jsonb_build_object(
                    'id', slug,
                    'level', level,
                    'title', title,
                    'meaning', meaning,
                    'structure', structure,
                    'note', note,
                    'pattern', pattern,
                    'examples', examples
                )::text
                FROM dictionary.grammar_points
                WHERE slug = @slug
                LIMIT 1;
                """;
            await using var cmd = source.CreateCommand(sql);
            cmd.Parameters.AddWithValue("slug", slug.Trim());
            var json = (string?)await cmd.ExecuteScalarAsync(ct);
            if (json is null)
                return ApiError.Result(ctx, 404, "GRAMMAR_NOT_FOUND", "Không tìm thấy mẫu ngữ pháp.");
            return Results.Content(json, "application/json; charset=utf-8");
        }
        catch (PostgresException e) when (e.SqlState == "42P01")
        {
            return ApiError.Result(ctx, 503, "GRAMMAR_UNAVAILABLE", "Kho ngữ pháp chưa được khởi tạo.");
        }
    }

    private static async Task<IResult> Translate(
        HttpContext ctx,
        IHttpClientFactory httpFactory,
        GeminiTranslationService gemini,
        CancellationToken ct)
    {
        var reqObj = await ReadJsonObjectAsync(ctx, ct);
        if (reqObj is null)
            return ApiError.Result(ctx, 400, "INVALID_REQUEST", "JSON không hợp lệ hoặc trống.");

        var text = ReadString(reqObj, "text")?.Trim() ?? "";
        if (text.Length == 0)
            return ApiError.Result(ctx, 400, "INVALID_REQUEST", "Văn bản cần dịch đang trống.");
        if (text.Length > 2000)
            return ApiError.Result(ctx, 400, "INVALID_REQUEST", "Văn bản vượt quá giới hạn 2000 ký tự.");

        var rawDirection = ReadString(reqObj, "direction")?.Trim().ToLowerInvariant();
        var direction = rawDirection == "vi-ja" ? "vi-ja" : "ja-vi";
        var rawMode = ReadString(reqObj, "mode")?.Trim().ToLowerInvariant();
        var mode = rawMode == "local" ? "local" : "auto";

        if (mode != "local" && gemini.IsConfigured)
        {
            var cloud = await gemini.TranslateAsync(text, direction, ct);
            if (cloud is not null)
            {
                var method = cloud.FromCache ? "cache" : "cloud";
                var part = new
                {
                    source = text,
                    text = cloud.Translation,
                    method,
                    confidence = 0.96,
                };
                return Results.Ok(new
                {
                    source = text,
                    text = cloud.Translation,
                    direction,
                    method,
                    engine = method,
                    model = cloud.Model,
                    confidence = 0.96,
                    parts = new[] { part },
                    issue = (string?)null,
                });
            }
        }

        var localPayload = JsonSerializer.Serialize(new { text, direction });
        return await ForwardJsonAsync(httpFactory, "/api/ai/translate", localPayload, ctx, ct);
    }

    private static async Task<IResult> Analyze(
        HttpContext ctx,
        IHttpClientFactory httpFactory,
        GeminiTranslationService gemini,
        CancellationToken ct)
    {
        var reqObj = await ReadJsonObjectAsync(ctx, ct);
        if (reqObj is null)
            return ApiError.Result(ctx, 400, "INVALID_REQUEST", "JSON không hợp lệ hoặc trống.");

        var text = ReadString(reqObj, "text")?.Trim() ?? "";
        if (text.Length == 0)
            return ApiError.Result(ctx, 400, "INVALID_REQUEST", "Văn bản cần phân tích đang trống.");
        if (text.Length > 4000)
            return ApiError.Result(ctx, 400, "INVALID_REQUEST", "Văn bản vượt quá giới hạn 4000 ký tự.");

        var rawMode = ReadString(reqObj, "mode")?.Trim().ToLowerInvariant();
        var mode = rawMode == "local" ? "local" : "auto";
        var useCloud = mode != "local" && gemini.IsConfigured;

        var aiPayload = JsonSerializer.Serialize(new { text, skipTranslation = useCloud });
        var client = httpFactory.CreateClient("AiService");
        using var content = new StringContent(aiPayload, Encoding.UTF8, "application/json");
        string body;
        try
        {
            using var resp = await client.PostAsync("/api/ai/analyze", content, ct);
            body = await resp.Content.ReadAsStringAsync(ct);
            if (!resp.IsSuccessStatusCode)
            {
                var status = (int)resp.StatusCode;
                if (status is 404 or 502 or 503 or 504 or >= 520)
                    return ApiError.Result(ctx, 503, "AI_UNAVAILABLE", "Dịch vụ AI đang tạm nghỉ.");
                return ApiError.Result(ctx, status, "AI_ERROR", "Dịch vụ AI gặp lỗi khi xử lý yêu cầu.");
            }
        }
        catch (HttpRequestException)
        {
            return ApiError.Result(ctx, 503, "AI_UNAVAILABLE", "Dịch vụ AI đang tạm nghỉ.");
        }
        catch (TaskCanceledException) when (!ct.IsCancellationRequested)
        {
            return ApiError.Result(ctx, 504, "AI_TIMEOUT", "Quá thời gian phản hồi từ dịch vụ AI.");
        }

        if (!useCloud)
            return Results.Content(body, "application/json; charset=utf-8");

        JsonObject? root;
        try
        {
            root = JsonNode.Parse(body) as JsonObject;
        }
        catch (JsonException)
        {
            return Results.Content(body, "application/json; charset=utf-8");
        }

        if (root?["sentences"] is not JsonArray sentences || sentences.Count == 0)
            return Results.Content(body, "application/json; charset=utf-8");

        var sentenceTexts = sentences
            .Select(s => s is JsonObject so ? ReadString(so, "text") ?? "" : "")
            .ToArray();

        var batch = await gemini.TranslateSentencesAlignedAsync(sentenceTexts, "ja-vi", ct);
        if (batch is not null)
        {
            var method = batch.FromCache ? "cache" : "cloud";
            for (var i = 0; i < sentences.Count && i < batch.Translations.Count; i++)
            {
                if (sentences[i] is not JsonObject sentObj) continue;
                sentObj["translation"] = batch.Translations[i];
                sentObj["translationConfidence"] = 0.96;
                sentObj["method"] = method;
            }
            root["translationEngine"] = method;
            root["translationModel"] = batch.Model;
            if (root["engine"] is JsonObject engineObj)
                engineObj["translator"] = batch.Model;
        }
        else
        {
            await FillLocalFallbackTranslationsAsync(client, sentences, sentenceTexts, root, ct);
        }

        return Results.Content(root.ToJsonString(), "application/json; charset=utf-8");
    }

    private static async Task FillLocalFallbackTranslationsAsync(
        HttpClient aiClient,
        JsonArray sentences,
        string[] sentenceTexts,
        JsonObject root,
        CancellationToken ct)
    {
        try
        {
            var fallbackPayload = JsonSerializer.Serialize(new { texts = sentenceTexts, direction = "ja-vi" });
            using var fallbackContent = new StringContent(fallbackPayload, Encoding.UTF8, "application/json");
            using var fallbackResp = await aiClient.PostAsync("/api/ai/translate-batch", fallbackContent, ct);
            if (!fallbackResp.IsSuccessStatusCode) return;

            var fallbackBody = await fallbackResp.Content.ReadAsStringAsync(ct);
            var fallbackNode = JsonNode.Parse(fallbackBody) as JsonObject;
            if (fallbackNode?["translations"] is not JsonArray translations) return;

            for (var i = 0; i < sentences.Count && i < translations.Count; i++)
            {
                if (sentences[i] is not JsonObject sentObj || translations[i] is not JsonObject trObj)
                    continue;
                sentObj["translation"] = ReadString(trObj, "text") ?? "";
                if (trObj["confidence"] is JsonValue confVal && confVal.TryGetValue<double>(out var conf))
                    sentObj["translationConfidence"] = conf;
                sentObj["method"] = ReadString(trObj, "method") ?? "local";
            }
            root["translationEngine"] = "local";
        }
        catch (Exception) when (!ct.IsCancellationRequested)
        {
            root["translationEngine"] = "unavailable";
        }
    }

    private static async Task<IResult> Ocr(
        HttpContext ctx,
        IHttpClientFactory httpFactory,
        CancellationToken ct)
    {
        if (!ctx.Request.HasFormContentType)
            return ApiError.Result(ctx, 400, "INVALID_REQUEST", "Vui lòng gửi tệp ảnh qua form-data.");

        var form = await ctx.Request.ReadFormAsync(ct);
        var file = form.Files.GetFile("image") ?? form.Files.FirstOrDefault();
        if (file is null || file.Length == 0)
            return ApiError.Result(ctx, 400, "EMPTY_IMAGE", "Vui lòng chọn tệp ảnh hợp lệ.");
        if (file.Length > MaxOcrUploadBytes)
            return ApiError.Result(ctx, 413, "IMAGE_TOO_LARGE", "Ảnh vượt quá giới hạn 15 MB.");

        var client = httpFactory.CreateClient("AiService");
        using var content = new MultipartFormDataContent();
        await using var stream = file.OpenReadStream();
        using var fileContent = new StreamContent(stream);
        fileContent.Headers.ContentType = new MediaTypeHeaderValue(
            string.IsNullOrWhiteSpace(file.ContentType) ? "image/jpeg" : file.ContentType);
        content.Add(fileContent, "image", string.IsNullOrWhiteSpace(file.FileName) ? "upload.jpg" : file.FileName);

        try
        {
            using var resp = await client.PostAsync("/api/ai/ocr", content, ct);
            var body = await resp.Content.ReadAsStringAsync(ct);
            if (!resp.IsSuccessStatusCode)
            {
                var status = (int)resp.StatusCode;
                if (status is 404 or 502 or 503 or 504 or >= 520)
                    return ApiError.Result(ctx, 503, "AI_UNAVAILABLE", "Dịch vụ AI đang tạm nghỉ.");
                return ApiError.Result(ctx, status, "AI_OCR_ERROR", "Không thể nhận diện chữ trong ảnh lúc này.");
            }
            return Results.Content(body, "application/json; charset=utf-8");
        }
        catch (HttpRequestException)
        {
            return ApiError.Result(ctx, 503, "AI_UNAVAILABLE", "Dịch vụ AI đang tạm nghỉ.");
        }
        catch (TaskCanceledException) when (!ct.IsCancellationRequested)
        {
            return ApiError.Result(ctx, 504, "AI_TIMEOUT", "Quá thời gian xử lý OCR. Hãy thử ảnh nhỏ hơn.");
        }
    }

    private static async Task<JsonObject?> ReadJsonObjectAsync(HttpContext ctx, CancellationToken ct)
    {
        using var reader = new StreamReader(ctx.Request.Body, Encoding.UTF8);
        var payload = await reader.ReadToEndAsync(ct);
        if (string.IsNullOrWhiteSpace(payload)) return null;
        try
        {
            return JsonNode.Parse(payload) as JsonObject;
        }
        catch (JsonException)
        {
            return null;
        }
    }

    private static string? ReadString(JsonObject obj, string key) =>
        obj[key] is JsonValue val && val.TryGetValue<string>(out var s) ? s : null;

    private static async Task<IResult> ForwardJsonAsync(
        IHttpClientFactory httpFactory,
        string path,
        string payload,
        HttpContext ctx,
        CancellationToken ct)
    {
        var client = httpFactory.CreateClient("AiService");
        using var content = new StringContent(payload, Encoding.UTF8, "application/json");
        try
        {
            using var resp = await client.PostAsync(path, content, ct);
            var body = await resp.Content.ReadAsStringAsync(ct);
            if (!resp.IsSuccessStatusCode)
            {
                var status = (int)resp.StatusCode;
                if (status is 404 or 502 or 503 or 504 or >= 520)
                    return ApiError.Result(ctx, 503, "AI_UNAVAILABLE", "Dịch vụ AI đang tạm nghỉ.");
                return ApiError.Result(ctx, status, "AI_ERROR", "Dịch vụ AI gặp lỗi khi xử lý yêu cầu.");
            }
            return Results.Content(body, "application/json; charset=utf-8");
        }
        catch (HttpRequestException)
        {
            return ApiError.Result(ctx, 503, "AI_UNAVAILABLE", "Dịch vụ AI đang tạm nghỉ.");
        }
        catch (TaskCanceledException) when (!ct.IsCancellationRequested)
        {
            return ApiError.Result(ctx, 504, "AI_TIMEOUT", "Quá thời gian phản hồi từ dịch vụ AI.");
        }
    }
}
