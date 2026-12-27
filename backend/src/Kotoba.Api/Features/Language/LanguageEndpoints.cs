using System.Net.Http.Headers;
using System.Text;
using System.Text.Json;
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
        string? level = null)
    {
        var folded = string.IsNullOrWhiteSpace(q) ? "" : FoldGrammarQuery(q);
        var levelFilter = string.IsNullOrWhiteSpace(level) ? "" : level.Trim();
        try
        {
            const string sql = """
                SELECT jsonb_build_object(
                    'items', COALESCE(jsonb_agg(
                        jsonb_build_object(
                            'id', slug,
                            'level', level,
                            'title', title,
                            'meaning', meaning,
                            'structure', structure,
                            'note', note,
                            'pattern', pattern,
                            'examples', examples
                        ) ORDER BY sort_order, id
                    ), '[]'::jsonb)
                )::text
                FROM dictionary.grammar_points
                WHERE (@level = '' OR level = @level)
                  AND (@q = '' OR search_text ILIKE '%' || @q || '%' OR title ILIKE '%' || @raw || '%' OR meaning ILIKE '%' || @raw || '%');
                """;
            await using var cmd = source.CreateCommand(sql);
            cmd.Parameters.AddWithValue("level", levelFilter);
            cmd.Parameters.AddWithValue("q", folded);
            cmd.Parameters.AddWithValue("raw", q?.Trim() ?? "");
            var json = (string?)await cmd.ExecuteScalarAsync(ct) ?? """{"items":[]}""";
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
        CancellationToken ct)
    {
        return await ProxyJsonAsync(ctx, httpFactory, "/api/ai/translate", ct);
    }

    private static async Task<IResult> Analyze(
        HttpContext ctx,
        IHttpClientFactory httpFactory,
        CancellationToken ct)
    {
        return await ProxyJsonAsync(ctx, httpFactory, "/api/ai/analyze", ct);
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

    private static async Task<IResult> ProxyJsonAsync(
        HttpContext ctx,
        IHttpClientFactory httpFactory,
        string path,
        CancellationToken ct)
    {
        using var reader = new StreamReader(ctx.Request.Body, Encoding.UTF8);
        var payload = await reader.ReadToEndAsync(ct);
        if (string.IsNullOrWhiteSpace(payload))
            return ApiError.Result(ctx, 400, "INVALID_REQUEST", "Dữ liệu yêu cầu trống.");

        try
        {
            using var _ = JsonDocument.Parse(payload);
        }
        catch (JsonException)
        {
            return ApiError.Result(ctx, 400, "INVALID_REQUEST", "JSON không hợp lệ.");
        }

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
