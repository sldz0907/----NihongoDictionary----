namespace Kotoba.Api;
internal static class ApiError
{
    public static IResult Result(HttpContext ctx, int status, string code, string title) =>
        Results.Problem(statusCode: status, title: title, extensions: new Dictionary<string, object?>
        { ["code"] = code, ["traceId"] = ctx.TraceIdentifier });
}
