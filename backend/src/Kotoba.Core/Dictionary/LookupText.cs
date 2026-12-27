using System.Globalization;
using System.Text;
using System.Text.RegularExpressions;

namespace Kotoba.Core.Dictionary;

public static partial class LookupText
{
    [GeneratedRegex(@"\s+")]
    private static partial Regex Whitespace();

    [GeneratedRegex(@"^[a-zA-Z'\-\s]+$")]
    private static partial Regex AsciiRomaji();

    private static readonly (string Roma, string Hira)[] RomajiTable =
    [
        ("kya", "きゃ"), ("kyu", "きゅ"), ("kyo", "きょ"),
        ("sha", "しゃ"), ("shu", "しゅ"), ("sho", "しょ"), ("sya", "しゃ"), ("syu", "しゅ"), ("syo", "しょ"),
        ("cha", "ちゃ"), ("chu", "ちゅ"), ("cho", "ちょ"), ("tya", "ちゃ"), ("tyu", "ちゅ"), ("tyo", "ちょ"),
        ("nya", "にゃ"), ("nyu", "にゅ"), ("nyo", "にょ"),
        ("hya", "ひゃ"), ("hyu", "ひゅ"), ("hyo", "ひょ"),
        ("mya", "みゃ"), ("myu", "みゅ"), ("myo", "みょ"),
        ("rya", "りゃ"), ("ryu", "りゅ"), ("ryo", "りょ"),
        ("gya", "ぎゃ"), ("gyu", "ぎゅ"), ("gyo", "ぎょ"),
        ("bya", "びゃ"), ("byu", "びゅ"), ("byo", "びょ"),
        ("pya", "ぴゃ"), ("pyu", "ぴゅ"), ("pyo", "ぴょ"),
        ("ja", "じゃ"), ("ju", "じゅ"), ("jo", "じょ"), ("jya", "じゃ"), ("jyu", "じゅ"), ("jyo", "じょ"),
        ("dya", "ぢゃ"), ("dyu", "ぢゅ"), ("dyo", "ぢょ"),
        ("shi", "し"), ("chi", "ち"), ("tsu", "つ"), ("fu", "ふ"), ("ji", "じ"),
        ("ka", "か"), ("ki", "き"), ("ku", "く"), ("ke", "け"), ("ko", "こ"),
        ("sa", "さ"), ("si", "し"), ("su", "す"), ("se", "せ"), ("so", "そ"),
        ("ta", "た"), ("ti", "ち"), ("tu", "つ"), ("te", "て"), ("to", "と"),
        ("na", "な"), ("ni", "に"), ("nu", "ぬ"), ("ne", "ね"), ("no", "の"),
        ("ha", "は"), ("hi", "ひ"), ("hu", "ふ"), ("he", "へ"), ("ho", "ほ"),
        ("ma", "ま"), ("mi", "み"), ("mu", "む"), ("me", "め"), ("mo", "も"),
        ("ya", "や"), ("yu", "ゆ"), ("yo", "よ"),
        ("ra", "ら"), ("ri", "り"), ("ru", "る"), ("re", "れ"), ("ro", "ろ"),
        ("wa", "わ"), ("wo", "を"),
        ("ga", "が"), ("gi", "ぎ"), ("gu", "ぐ"), ("ge", "げ"), ("go", "ご"),
        ("za", "ざ"), ("zi", "じ"), ("zu", "ず"), ("ze", "ぜ"), ("zo", "ぞ"),
        ("da", "だ"), ("di", "ぢ"), ("du", "づ"), ("de", "で"), ("do", "ど"),
        ("ba", "ば"), ("bi", "び"), ("bu", "ぶ"), ("be", "べ"), ("bo", "ぼ"),
        ("pa", "ぱ"), ("pi", "ぴ"), ("pu", "ぷ"), ("pe", "ぺ"), ("po", "ぽ"),
        ("a", "あ"), ("i", "い"), ("u", "う"), ("e", "え"), ("o", "お"),
        ("n'", "ん"), ("nn", "ん"),
    ];

    public static string Japanese(string value) =>
        new(Whitespace().Replace(value.Normalize(NormalizationForm.FormKC).Trim(), " ")
            .Select(c => c is >= '\u30A1' and <= '\u30F6' ? (char)(c - 0x60) : c).ToArray());

    public static string Vietnamese(string value) =>
        Whitespace().Replace(string.Concat(value.Normalize(NormalizationForm.FormD)
            .Where(c => CharUnicodeInfo.GetUnicodeCategory(c) is not (UnicodeCategory.NonSpacingMark or UnicodeCategory.SpacingCombiningMark)))
            .ToLowerInvariant().Replace('đ', 'd').Trim(), " ");

    /// <summary>
    /// Converts pure ASCII Hepburn/Kunrei romaji (e.g. "sanpo", "tenki", "arigatou") to Hiragana.
    /// Returns null if the input is not pure ASCII romaji or cannot be completely converted.
    /// </summary>
    public static string? RomajiToHiragana(string value)
    {
        var raw = Whitespace().Replace(value.Trim(), "").ToLowerInvariant();
        if (raw.Length < 2 || raw.Length > 40 || !AsciiRomaji().IsMatch(raw))
            return null;

        var sb = new StringBuilder(raw.Length);
        var i = 0;
        while (i < raw.Length)
        {
            var c = raw[i];
            if (c is '-' or '\'')
            {
                if (c == '-') sb.Append('ー');
                i++;
                continue;
            }
            // Sokuon (double consonant like kk, tt, pp, ss, or tch)
            if (i + 1 < raw.Length && c is not ('a' or 'i' or 'u' or 'e' or 'o' or 'n'))
            {
                if (raw[i + 1] == c || (c == 't' && raw[i + 1] == 'c'))
                {
                    sb.Append('っ');
                    i++;
                    continue;
                }
            }
            // Syllabic 'n' before consonant or end of word (e.g. sanpo -> さんぽ, tenki -> てんき)
            if (c == 'n' && (i + 1 == raw.Length || (raw[i + 1] is not ('a' or 'i' or 'u' or 'e' or 'o' or 'y' or 'n' or '\''))))
            {
                sb.Append('ん');
                i++;
                continue;
            }
            // Also handle "m" before b/p/m (Hepburn "sampo" -> さんぽ)
            if (c == 'm' && i + 1 < raw.Length && raw[i + 1] is 'b' or 'p')
            {
                sb.Append('ん');
                i++;
                continue;
            }
            var matched = false;
            foreach (var (roma, hira) in RomajiTable)
            {
                if (i + roma.Length <= raw.Length && raw.AsSpan(i, roma.Length).SequenceEqual(roma))
                {
                    sb.Append(hira);
                    i += roma.Length;
                    matched = true;
                    break;
                }
            }
            if (!matched) return null;
        }
        return sb.Length > 0 ? sb.ToString() : null;
    }
}
