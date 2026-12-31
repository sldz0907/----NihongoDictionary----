using System.Collections.Concurrent;
using System.Net;
using System.Text;
using System.Text.Json;
using System.Text.Json.Nodes;

namespace Kotoba.Api.Features.Language;

internal sealed record CloudTranslationResult(string Translation, string Model, bool FromCache);
internal sealed record CloudBatchResult(IReadOnlyList<string> Translations, string Model, bool FromCache);

internal sealed class GeminiTranslationService
{
    private const int MaxCacheEntries = 2000;
    private static readonly TimeSpan CacheTtl = TimeSpan.FromHours(24);
    private static readonly TimeSpan PerModelTimeout = TimeSpan.FromSeconds(12);
    private static readonly TimeSpan RateLimitCooldown = TimeSpan.FromSeconds(65);
    private static readonly TimeSpan DailyQuotaCooldown = TimeSpan.FromMinutes(10);
    private static readonly TimeSpan TransientCooldown = TimeSpan.FromSeconds(45);
    private static readonly TimeSpan UnsupportedModelCooldown = TimeSpan.FromHours(6);

    private static readonly string[] DefaultModels =
    [
        "gemini-3.1-flash-lite",
        "gemini-3.5-flash-lite",
        "gemini-2.5-flash",
        "gemini-flash-lite-latest",
        "gemma-4-26b-a4b-it",
        "gemma-4-31b-it",
    ];

    private sealed record SingleCacheEntry(string Translation, string Model, DateTimeOffset ExpiresAt);
    private sealed record BatchCacheEntry(string[] Translations, string Model, DateTimeOffset ExpiresAt);

    private readonly IHttpClientFactory _httpFactory;
    private readonly ILogger<GeminiTranslationService> _logger;
    private readonly string _apiKey;
    private readonly string[] _models;
    private readonly ConcurrentDictionary<string, DateTimeOffset> _cooldowns = new(StringComparer.OrdinalIgnoreCase);
    private readonly ConcurrentDictionary<string, SingleCacheEntry> _singleCache = new(StringComparer.Ordinal);
    private readonly ConcurrentDictionary<string, BatchCacheEntry> _batchCache = new(StringComparer.Ordinal);

    public GeminiTranslationService(
        IConfiguration config,
        IHttpClientFactory httpFactory,
        ILogger<GeminiTranslationService> logger)
    {
        _httpFactory = httpFactory;
        _logger = logger;

        var rawKey = FirstNonEmpty(
            config["Gemini:ApiKey"],
            config["GEMINI_API_KEY"],
            Environment.GetEnvironmentVariable("GEMINI_API_KEY"));
        _apiKey = rawKey?.Trim() ?? "";

        var rawModels = FirstNonEmpty(
            config["Gemini:Models"],
            config["GEMINI_MODELS"],
            Environment.GetEnvironmentVariable("GEMINI_MODELS"));
        if (!string.IsNullOrWhiteSpace(rawModels))
        {
            var parsed = rawModels
                .Split(',', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries)
                .Where(m => m.Length > 0)
                .Distinct(StringComparer.OrdinalIgnoreCase)
                .ToArray();
            _models = parsed.Length > 0 ? parsed : DefaultModels;
        }
        else
        {
            _models = DefaultModels;
        }
    }

    public bool IsConfigured => _apiKey.Length > 0;

    public async Task<CloudTranslationResult?> TranslateAsync(
        string text,
        string direction,
        CancellationToken ct)
    {
        if (!IsConfigured) return null;
        var cleaned = text.Trim();
        if (cleaned.Length == 0) return null;

        var cacheKey = $"{direction}\n{cleaned}";
        var now = DateTimeOffset.UtcNow;
        if (_singleCache.TryGetValue(cacheKey, out var cached) && cached.ExpiresAt > now)
            return new CloudTranslationResult(cached.Translation, cached.Model, FromCache: true);

        var prompt = BuildSinglePrompt(cleaned, direction);
        var maxTokens = Math.Clamp(cleaned.Length * 4 + 256, 512, 4096);

        var result = await CallCascadeAsync(
            prompt,
            maxTokens,
            raw =>
            {
                var cleanedOutput = StripOuterCodeFence(raw).Trim();
                return string.IsNullOrWhiteSpace(cleanedOutput) ? null : cleanedOutput;
            },
            ct);

        if (result is null) return null;

        PruneIfNeeded(_singleCache, e => e.ExpiresAt, now);
        _singleCache[cacheKey] = new SingleCacheEntry(result.Value.Value, result.Value.Model, now.Add(CacheTtl));
        return new CloudTranslationResult(result.Value.Value, result.Value.Model, FromCache: false);
    }

    public async Task<CloudBatchResult?> TranslateSentencesAlignedAsync(
        IReadOnlyList<string> sentences,
        string direction,
        CancellationToken ct)
    {
        if (!IsConfigured || sentences.Count == 0) return null;

        var normalized = sentences.Select(s => (s ?? "").Trim()).ToArray();
        if (normalized.All(s => s.Length == 0))
            return new CloudBatchResult(normalized, "none", FromCache: true);

        var cacheKey = $"{direction}\0{JsonSerializer.Serialize(normalized)}";
        var now = DateTimeOffset.UtcNow;
        if (_batchCache.TryGetValue(cacheKey, out var cached) && cached.ExpiresAt > now)
            return new CloudBatchResult(cached.Translations, cached.Model, FromCache: true);

        var totalChars = normalized.Sum(s => s.Length);
        var prompt = BuildAlignedBatchPrompt(normalized, direction);
        var maxTokens = Math.Clamp(totalChars * 5 + 512, 1024, 8192);

        var result = await CallCascadeAsync(
            prompt,
            maxTokens,
            raw => ParseAlignedJsonArray(raw, normalized),
            ct);

        if (result is null) return null;

        PruneIfNeeded(_batchCache, e => e.ExpiresAt, now);
        _batchCache[cacheKey] = new BatchCacheEntry(result.Value.Value, result.Value.Model, now.Add(CacheTtl));
        return new CloudBatchResult(result.Value.Value, result.Value.Model, FromCache: false);
    }

    private async Task<(T Value, string Model)?> CallCascadeAsync<T>(
        string prompt,
        int maxOutputTokens,
        Func<string, T?> parser,
        CancellationToken ct) where T : class
    {
        var client = _httpFactory.CreateClient("GeminiApi");
        var payloadJson = JsonSerializer.Serialize(new
        {
            contents = new[]
            {
                new
                {
                    role = "user",
                    parts = new[] { new { text = prompt } },
                },
            },
            generationConfig = new
            {
                temperature = 0.2,
                maxOutputTokens,
            },
        });

        foreach (var model in _models)
        {
            ct.ThrowIfCancellationRequested();

            var now = DateTimeOffset.UtcNow;
            if (_cooldowns.TryGetValue(model, out var until) && until > now)
                continue;

            using var content = new StringContent(payloadJson, Encoding.UTF8, "application/json");
            using var req = new HttpRequestMessage(
                HttpMethod.Post,
                $"v1beta/models/{Uri.EscapeDataString(model)}:generateContent")
            {
                Content = content,
            };
            req.Headers.TryAddWithoutValidation("x-goog-api-key", _apiKey);

            using var modelCts = CancellationTokenSource.CreateLinkedTokenSource(ct);
            modelCts.CancelAfter(PerModelTimeout);

            try
            {
                using var resp = await client.SendAsync(req, modelCts.Token);
                var body = await resp.Content.ReadAsStringAsync(modelCts.Token);

                if (!resp.IsSuccessStatusCode)
                {
                    ApplyCooldown(model, resp.StatusCode, body);
                    continue;
                }

                var text = ExtractResponseText(body);
                if (string.IsNullOrWhiteSpace(text))
                {
                    _logger.LogWarning("Gemini model {Model} returned empty content; trying next.", model);
                    continue;
                }

                var parsed = parser(text);
                if (parsed is null)
                {
                    _logger.LogWarning("Gemini model {Model} returned unparseable output; trying next.", model);
                    continue;
                }

                return (parsed, model);
            }
            catch (OperationCanceledException) when (ct.IsCancellationRequested)
            {
                throw;
            }
            catch (OperationCanceledException)
            {
                _cooldowns[model] = DateTimeOffset.UtcNow.Add(TransientCooldown);
                _logger.LogWarning("Gemini model {Model} timed out after {Seconds}s; cooling down.", model, PerModelTimeout.TotalSeconds);
            }
            catch (HttpRequestException ex)
            {
                _cooldowns[model] = DateTimeOffset.UtcNow.Add(TransientCooldown);
                _logger.LogWarning("Gemini model {Model} network error ({ErrorType}); cooling down.", model, ex.GetType().Name);
            }
        }

        return null;
    }

    private void ApplyCooldown(string model, HttpStatusCode status, string body)
    {
        var now = DateTimeOffset.UtcNow;
        if (status == HttpStatusCode.TooManyRequests)
        {
            var isDaily = body.Contains("per day", StringComparison.OrdinalIgnoreCase)
                || body.Contains("PerDay", StringComparison.OrdinalIgnoreCase)
                || body.Contains("RPD", StringComparison.OrdinalIgnoreCase);
            var duration = isDaily ? DailyQuotaCooldown : RateLimitCooldown;
            _cooldowns[model] = now.Add(duration);
            _logger.LogWarning("Gemini model {Model} hit 429; cooling down {Seconds}s.", model, (int)duration.TotalSeconds);
            return;
        }

        if (status is HttpStatusCode.NotFound or HttpStatusCode.BadRequest)
        {
            _cooldowns[model] = now.Add(UnsupportedModelCooldown);
            _logger.LogWarning("Gemini model {Model} returned {Status}; cooling down {Hours}h.", model, (int)status, (int)UnsupportedModelCooldown.TotalHours);
            return;
        }

        if (status is HttpStatusCode.ServiceUnavailable or HttpStatusCode.InternalServerError or HttpStatusCode.GatewayTimeout)
        {
            _cooldowns[model] = now.Add(TransientCooldown);
            _logger.LogWarning("Gemini model {Model} returned {Status}; cooling down {Seconds}s.", model, (int)status, (int)TransientCooldown.TotalSeconds);
            return;
        }

        _cooldowns[model] = now.Add(TransientCooldown);
        _logger.LogWarning("Gemini model {Model} returned unexpected status {Status}; trying next.", model, (int)status);
    }

    private static string BuildSinglePrompt(string text, string direction)
    {
        if (direction == "vi-ja")
        {
            return $$"""
                You are an expert Vietnamese-to-Japanese translator for a dictionary and language learning app.
                Translate the Vietnamese text below into natural, idiomatic Japanese.
                Rules:
                - Understand the full context, tone, and intended politeness (use polite です/ます form unless the source is clearly casual).
                - Keep line breaks if the input has multiple lines or sentences.
                - Output ONLY the final Japanese translation. No explanations, no romaji, no quotes, no markdown.

                Text:
                {{text}}
                """;
        }

        return $$"""
            You are an expert Japanese-to-Vietnamese translator for a dictionary and language learning app.
            Translate the Japanese text below into natural, idiomatic Vietnamese.
            Rules:
            - Read the full context carefully and resolve omitted Japanese subjects (pro-drop) naturally instead of translating blindly as "nó".
            - Preserve politeness, humor, tone, and register accurately.
            - Transliterate katakana foreign/proper names naturally (for example: ヤンさん -> Yan, anh Yan, or chị Yan depending on context).
            - Keep line breaks if the input has multiple lines.
            - Output ONLY the final Vietnamese translation. No explanations, no romaji, no quotes, no markdown.

            Text:
            {{text}}
            """;
    }

    private static string BuildAlignedBatchPrompt(IReadOnlyList<string> sentences, string direction)
    {
        var jsonInput = JsonSerializer.Serialize(sentences);
        var targetLang = direction == "vi-ja" ? "Japanese" : "Vietnamese";
        var extraRule = direction == "vi-ja"
            ? "- Use natural, polite Japanese (です/ます) unless the passage is clearly casual."
            : "- Resolve omitted Japanese subjects (pro-drop), pronouns, and honorifics consistently across the entire passage.\n- Transliterate katakana proper names naturally (for example: ヤンさん -> Yan).";

        return $$"""
            You are an expert translator for a Japanese-Vietnamese dictionary app.
            Translate the JSON array of {{sentences.Count}} consecutive lines/sentences into natural, idiomatic {{targetLang}}.
            Rules:
            - Read ALL sentences together first so subjects, pronouns, names, tense, and tone remain completely consistent across the whole passage.
            - Return ONLY a valid JSON array of EXACTLY {{sentences.Count}} strings, where index i is the translation of input index i.
            - Do NOT merge, split, skip, or reorder sentences.
            - Do NOT add numbering, explanations, or extra text outside the JSON array.
            {{extraRule}}

            Input JSON:
            {{jsonInput}}
            """;
    }

    private static string? ExtractResponseText(string json)
    {
        try
        {
            var root = JsonNode.Parse(json);
            var parts = root?["candidates"]?[0]?["content"]?["parts"] as JsonArray;
            if (parts is null || parts.Count == 0) return null;

            var sb = new StringBuilder();
            foreach (var part in parts)
            {
                if (part is not JsonObject obj) continue;
                if (obj["thought"] is JsonValue tv && tv.TryGetValue<bool>(out var isThought) && isThought)
                    continue;
                if (obj["text"] is JsonValue textVal && textVal.TryGetValue<string>(out var chunk))
                    sb.Append(chunk);
            }
            return sb.ToString();
        }
        catch (JsonException)
        {
            return null;
        }
    }

    private static string[]? ParseAlignedJsonArray(string raw, IReadOnlyList<string> inputs)
    {
        var cleaned = StripOuterCodeFence(raw).Trim();
        var start = cleaned.IndexOf('[');
        var end = cleaned.LastIndexOf(']');
        if (start < 0 || end <= start) return null;

        var slice = cleaned[start..(end + 1)];
        try
        {
            var items = JsonSerializer.Deserialize<string[]>(slice);
            if (items is null || items.Length != inputs.Count) return null;

            var result = new string[items.Length];
            for (var i = 0; i < items.Length; i++)
            {
                var translated = (items[i] ?? "").Trim();
                if (inputs[i].Length > 0 && translated.Length == 0)
                    return null;
                result[i] = translated;
            }
            return result;
        }
        catch (JsonException)
        {
            return null;
        }
    }

    private static string StripOuterCodeFence(string text)
    {
        var trimmed = text.Trim();
        if (!trimmed.StartsWith("```", StringComparison.Ordinal))
            return trimmed;

        var firstNewline = trimmed.IndexOf('\n');
        if (firstNewline < 0) return trimmed;
        var inner = trimmed[(firstNewline + 1)..];
        var lastFence = inner.LastIndexOf("```", StringComparison.Ordinal);
        return lastFence >= 0 ? inner[..lastFence].Trim() : inner.Trim();
    }

    private static void PruneIfNeeded<TEntry>(
        ConcurrentDictionary<string, TEntry> cache,
        Func<TEntry, DateTimeOffset> getExpiry,
        DateTimeOffset now)
    {
        if (cache.Count < MaxCacheEntries) return;

        foreach (var kvp in cache)
        {
            if (getExpiry(kvp.Value) <= now)
                cache.TryRemove(kvp.Key, out _);
        }

        if (cache.Count < MaxCacheEntries) return;

        var dropCount = MaxCacheEntries / 4;
        var oldestKeys = cache
            .OrderBy(kvp => getExpiry(kvp.Value))
            .Take(dropCount)
            .Select(kvp => kvp.Key)
            .ToArray();
        foreach (var key in oldestKeys)
            cache.TryRemove(key, out _);
    }

    private static string? FirstNonEmpty(params string?[] candidates) =>
        candidates.FirstOrDefault(c => !string.IsNullOrWhiteSpace(c));
}
