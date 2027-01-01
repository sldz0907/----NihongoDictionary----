using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using Kotoba.Core.Dictionary;
using Kotoba.Core.Learning;
using Npgsql;
using NpgsqlTypes;

namespace Kotoba.Infrastructure.Learning;

public sealed class PostgresLearningStore(NpgsqlDataSource db,IDictionaryStore dictionary,TimeProvider clock)
{
    internal static readonly JsonSerializerOptions Json=new(JsonSerializerDefaults.Web);
    private const string CardJson="""
        jsonb_build_object('id',c.id,'deckId',c.deck_id,'front',c.front,'reading',c.reading,'back',c.back,'example',c.example,'translation',c.translation,
        'entryId',c.entry_id,'senseId',c.sense_id,'grammarSlug',c.source_snapshot->>'grammarSlug','version',c.version,'dueAt',s.due_at,'repetitions',s.repetitions,'intervalDays',s.interval_days,'ease',s.ease,'learning',s.learning)
        """;
    internal static void Args(NpgsqlCommand c,params (string,object?)[] args){foreach(var (key,value) in args)c.Parameters.AddWithValue(key,value??DBNull.Value);}
    private static async Task<T?> Read<T>(NpgsqlCommand c,CancellationToken ct){var value=await c.ExecuteScalarAsync(ct);return value is string text?JsonSerializer.Deserialize<T>(text,Json):default;}
    private async Task<T> Mutate<T>(Guid user,Func<NpgsqlConnection,NpgsqlTransaction,Task<T>> action,CancellationToken ct)
    {
        await using var connection=await db.OpenConnectionAsync(ct);await using var tx=await connection.BeginTransactionAsync(ct);
        await using(var gate=new NpgsqlCommand("SELECT pg_advisory_xact_lock(hashtextextended('study:'||@user::text,0))",connection,tx)){Args(gate,("user",user));await gate.ExecuteNonQueryAsync(ct);}
        try{var result=await action(connection,tx);await tx.CommitAsync(ct);return result;}
        catch(PostgresException e) when(e.SqlState=="23505") {throw new LearningError(409,e.ConstraintName=="deck_name"?"DUPLICATE_DECK":"DUPLICATE_CARD",e.ConstraintName=="deck_name"?"Bạn đã có bộ thẻ mang tên này.":"Thẻ này đã có trong bộ.");}
    }
    private static async Task OwnDeck(Guid user,Guid deck,NpgsqlConnection c,NpgsqlTransaction tx,CancellationToken ct)
    {
        await using var cmd=new NpgsqlCommand("SELECT 1 FROM study.decks WHERE id=@deck AND user_id=@user FOR UPDATE",c,tx);Args(cmd,("deck",deck),("user",user));
        if(await cmd.ExecuteScalarAsync(ct) is null)throw new LearningError(404,"DECK_NOT_FOUND","Không tìm thấy bộ thẻ.");
    }
    private static async Task<Card> GetCard(Guid user,Guid id,NpgsqlConnection connection,NpgsqlTransaction? tx,CancellationToken ct)
    {
        await using var cmd=new NpgsqlCommand($"SELECT ({CardJson})::text FROM study.cards c JOIN study.card_schedules s ON s.card_id=c.id WHERE c.id=@id AND c.user_id=@user",connection,tx);Args(cmd,("id",id),("user",user));
        return await Read<Card>(cmd,ct)??throw new LearningError(404,"CARD_NOT_FOUND","Không tìm thấy thẻ.");
    }
    public async Task<Deck[]> Decks(Guid user,CancellationToken ct)
    {
        await using var cmd=db.CreateCommand($"""
            SELECT coalesce(jsonb_agg(row ORDER BY created_at DESC,id),'[]')::text FROM (
            SELECT d.id,d.created_at,jsonb_build_object('id',d.id,'name',d.name,'description',d.description,'createdAt',d.created_at,
              'cards',(SELECT count(*) FROM study.cards c WHERE c.deck_id=d.id),
              'due',(SELECT count(*) FROM study.cards c JOIN study.card_schedules s ON s.card_id=c.id WHERE c.deck_id=d.id AND {ReviewEligibility.Sql})) AS row
            FROM study.decks d WHERE d.user_id=@user) q
            """);var now=clock.GetUtcNow();Args(cmd,("user",user),("now",now),("learnAhead",ReviewEligibility.Cutoff(now)));return await Read<Deck[]>(cmd,ct)??[];
    }
    public Task<Guid> SaveDeck(Guid user,Guid? id,DeckInput input,CancellationToken ct)=>Mutate(user,async(c,tx)=>{
        var name=StudyValidation.Required(input.Name,100,"Tên bộ thẻ");var description=StudyValidation.Optional(input.Description,1000,"Mô tả");var deck=id??Guid.NewGuid();
        if(id is not null)await OwnDeck(user,deck,c,tx,ct);
        else{await using var count=new NpgsqlCommand("SELECT count(*) FROM study.decks WHERE user_id=@user",c,tx);Args(count,("user",user));if((long)(await count.ExecuteScalarAsync(ct))!>=100)throw new LearningError(400,"DECK_LIMIT","Mỗi tài khoản tối đa 100 bộ thẻ.");}
        await using var cmd=new NpgsqlCommand(id is null?"INSERT INTO study.decks(id,user_id,name,description) VALUES(@id,@user,@name,@description)":"UPDATE study.decks SET name=@name,description=@description WHERE id=@id AND user_id=@user",c,tx);
        Args(cmd,("id",deck),("user",user),("name",name),("description",description));await cmd.ExecuteNonQueryAsync(ct);return deck;
    },ct);
    public Task<bool> DeleteDeck(Guid user,Guid id,CancellationToken ct)=>Mutate(user,async(c,tx)=>{await OwnDeck(user,id,c,tx,ct);await using var cmd=new NpgsqlCommand("DELETE FROM study.decks WHERE id=@id AND user_id=@user",c,tx);Args(cmd,("id",id),("user",user));await cmd.ExecuteNonQueryAsync(ct);return true;},ct);

    public async Task<Card[]> Cards(Guid user,Guid deck,int page,int size,CancellationToken ct)
    {
        if(page<1||page>100000||size<1||size>100)throw new LearningError(400,"INVALID_PAGE","Phân trang không hợp lệ.");
        await using var owner=db.CreateCommand("SELECT 1 FROM study.decks WHERE id=@deck AND user_id=@user");Args(owner,("deck",deck),("user",user));if(await owner.ExecuteScalarAsync(ct) is null)throw new LearningError(404,"DECK_NOT_FOUND","Không tìm thấy bộ thẻ.");
        await using var cmd=db.CreateCommand($"SELECT coalesce(jsonb_agg(row),'[]')::text FROM (SELECT {CardJson} row FROM study.cards c JOIN study.card_schedules s ON s.card_id=c.id WHERE c.user_id=@user AND c.deck_id=@deck ORDER BY c.created_at DESC,c.id LIMIT @size OFFSET @offset) q");Args(cmd,("user",user),("deck",deck),("size",size),("offset",(page-1)*size));return await Read<Card[]>(cmd,ct)??[];
    }
    private static string Identity(Guid? entry,Guid? sense,string? grammarSlug,string front,string reading,string back)=>
        entry is not null ? $"dictionary:{entry}:{sense}" :
        !string.IsNullOrWhiteSpace(grammarSlug) ? $"grammar:{grammarSlug.Trim()}" :
        "manual:"+Convert.ToHexStringLower(SHA256.HashData(Encoding.UTF8.GetBytes(JsonSerializer.Serialize(new[]{front,reading,back}))));
    private static async Task Capacity(Guid deck,int additional,NpgsqlConnection c,NpgsqlTransaction tx,CancellationToken ct)
    {
        await using var cmd=new NpgsqlCommand("SELECT count(*) FROM study.cards WHERE deck_id=@deck",c,tx);Args(cmd,("deck",deck));if((long)(await cmd.ExecuteScalarAsync(ct))!+additional>5000)throw new LearningError(400,"CARD_LIMIT","Một bộ tối đa 5.000 thẻ.");
    }
    private async Task<bool> Insert(Guid user,Guid deck,Guid id,CardInput input,string snapshot,NpgsqlConnection c,NpgsqlTransaction tx,CancellationToken ct,bool skipDuplicate=false)
    {
        string front=StudyValidation.Required(input.Front,500,"Mặt trước"),reading=StudyValidation.Optional(input.Reading,500,"Cách đọc"),back=StudyValidation.Required(input.Back,10000,"Mặt sau");
        string grammarSlug=StudyValidation.Optional(input.GrammarSlug,120,"Mã ngữ pháp");
        await using var cmd=new NpgsqlCommand("""
            INSERT INTO study.cards(id,user_id,deck_id,front,reading,back,example,translation,entry_id,sense_id,source_snapshot,identity_key)
            VALUES(@id,@user,@deck,@front,@reading,@back,@example,@translation,@entry,@sense,@snapshot,@key)
            """+(skipDuplicate?" ON CONFLICT(deck_id,identity_key) DO NOTHING":""),c,tx);
        Args(cmd,("id",id),("user",user),("deck",deck),("front",front),("reading",reading),("back",back),
            ("example",StudyValidation.Optional(input.Example,3000,"Ví dụ")),("translation",StudyValidation.Optional(input.Translation,3000,"Nghĩa ví dụ")),("entry",input.EntryId),("sense",input.SenseId),("key",Identity(input.EntryId,input.SenseId,grammarSlug,front,reading,back)));
        cmd.Parameters.AddWithValue("snapshot",NpgsqlDbType.Jsonb,snapshot);
        if(await cmd.ExecuteNonQueryAsync(ct)==0)return false;
        await using var schedule=new NpgsqlCommand("INSERT INTO study.card_schedules(card_id,user_id,due_at) VALUES(@id,@user,@now)",c,tx);Args(schedule,("id",id),("user",user),("now",clock.GetUtcNow()));await schedule.ExecuteNonQueryAsync(ct);return true;
    }
    public async Task<Card> AddCard(Guid user,Guid deck,CardInput input,CancellationToken ct)
    {
        if((input.EntryId is null)!=(input.SenseId is null))throw new LearningError(400,"INVALID_SOURCE","Cần chọn cả mục từ và nghĩa.");
        var grammarSlug=StudyValidation.Optional(input.GrammarSlug,120,"Mã ngữ pháp");
        if(input.EntryId is not null && !string.IsNullOrEmpty(grammarSlug))throw new LearningError(400,"INVALID_SOURCE","Thẻ chỉ được gắn với mục từ hoặc ngữ pháp, không phải cả hai.");
        var snapshot="{}";
        if(input.EntryId is Guid entryId&&input.SenseId is Guid senseId){
            var entry=await dictionary.GetAsync(entryId,ct)??throw new LearningError(404,"ENTRY_NOT_FOUND","Mục từ không còn được công bố.");
            var sense=entry.Senses.FirstOrDefault(s=>s.Id==senseId)??throw new LearningError(400,"INVALID_SOURCE","Nghĩa không thuộc mục từ.");
            var preview=PreviewBuilder.Build(entry,sense,input.WrittenFormId,input.ReadingFormId,input.ExampleId)??throw new LearningError(400,"INVALID_SOURCE","Cách viết/cách đọc/ví dụ không thuộc nghĩa đã chọn.");
            snapshot=JsonSerializer.Serialize(new{preview,entry.Sources,entry.Kanji},Json);
        } else if(!string.IsNullOrEmpty(grammarSlug)) {
            snapshot=JsonSerializer.Serialize(new{kind="grammar",grammarSlug},Json);
        }
        return await Mutate(user,async(c,tx)=>{await OwnDeck(user,deck,c,tx,ct);await Capacity(deck,1,c,tx,ct);var id=Guid.NewGuid();await Insert(user,deck,id,input with{GrammarSlug=string.IsNullOrEmpty(grammarSlug)?null:grammarSlug},snapshot,c,tx,ct);return await GetCard(user,id,c,tx,ct);},ct);
    }
    public Task<Card> EditCard(Guid user,Guid id,CardInput input,Guid deck,CancellationToken ct)=>Mutate(user,async(c,tx)=>{
        var old=await GetCard(user,id,c,tx,ct);if(input.Version!=old.Version)throw new LearningError(409,"CARD_CHANGED","Thẻ đã thay đổi ở tab khác. Hãy tải lại.");
        await OwnDeck(user,deck,c,tx,ct);if(deck!=old.DeckId)await Capacity(deck,1,c,tx,ct);
        string front=StudyValidation.Required(input.Front,500,"Mặt trước"),reading=StudyValidation.Optional(input.Reading,500,"Cách đọc"),back=StudyValidation.Required(input.Back,10000,"Mặt sau");
        await using var cmd=new NpgsqlCommand("UPDATE study.cards SET deck_id=@deck,front=@front,reading=@reading,back=@back,example=@example,translation=@translation,identity_key=@key,version=version+1,updated_at=@now WHERE id=@id AND user_id=@user",c,tx);
        Args(cmd,("id",id),("user",user),("deck",deck),("front",front),("reading",reading),("back",back),("example",StudyValidation.Optional(input.Example,3000,"Ví dụ")),("translation",StudyValidation.Optional(input.Translation,3000,"Nghĩa ví dụ")),("key",Identity(old.EntryId,old.SenseId,old.GrammarSlug,front,reading,back)),("now",clock.GetUtcNow()));await cmd.ExecuteNonQueryAsync(ct);return await GetCard(user,id,c,tx,ct);
    },ct);
    public Task<bool> DeleteCard(Guid user,Guid id,CancellationToken ct)=>Mutate(user,async(c,tx)=>{await GetCard(user,id,c,tx,ct);await using var cmd=new NpgsqlCommand("DELETE FROM study.cards WHERE id=@id AND user_id=@user",c,tx);Args(cmd,("id",id),("user",user));await cmd.ExecuteNonQueryAsync(ct);return true;},ct);
    public async Task<string> Export(Guid user,Guid deck,CancellationToken ct)
    {
        await using var owner=db.CreateCommand("SELECT 1 FROM study.decks WHERE id=@id AND user_id=@user");Args(owner,("id",deck),("user",user));if(await owner.ExecuteScalarAsync(ct) is null)throw new LearningError(404,"DECK_NOT_FOUND","Không tìm thấy bộ thẻ.");
        await using var cmd=db.CreateCommand($"SELECT coalesce(jsonb_agg(row),'[]')::text FROM (SELECT {CardJson} row FROM study.cards c JOIN study.card_schedules s ON s.card_id=c.id WHERE c.user_id=@user AND c.deck_id=@deck ORDER BY c.created_at,c.id) q");Args(cmd,("user",user),("deck",deck));var csv=CardCsv.Export(await Read<Card[]>(cmd,ct)??[]);if(csv.Length>10_000_000)throw new LearningError(400,"CSV_TOO_LARGE","Bộ quá lớn để xuất CSV một lần.");return csv;
    }
    public Task<CsvImportResult> Import(Guid user,Guid deck,string csv,CancellationToken ct)
    {
        var rows=CardCsv.Parse(csv);
        return Mutate(user,async(c,tx)=>{await OwnDeck(user,deck,c,tx,ct);var imported=0;
            foreach(var row in rows){
                if(row.EntryId is not null){await using var source=new NpgsqlCommand("SELECT 1 FROM dictionary.entry_senses WHERE id=@sense AND entry_id=@entry",c,tx);Args(source,("sense",row.SenseId),("entry",row.EntryId));if(await source.ExecuteScalarAsync(ct) is null)throw new LearningError(400,"INVALID_CSV_SOURCE","CSV có mục từ/nghĩa không tồn tại. Chưa nhập thẻ nào.");}
                if(await Insert(user,deck,Guid.NewGuid(),new(row.Front,row.Reading,row.Back,row.Example,row.Translation,row.EntryId,row.SenseId),"{\"importedCsv\":true}",c,tx,ct,true))imported++;
            }
            await Capacity(deck,0,c,tx,ct);return new CsvImportResult(imported,rows.Length-imported);
        },ct);
    }
    public async Task<Card[]> Due(Guid user, Guid? deck, CancellationToken ct, Guid? lastCard = null)
    {
        var now = clock.GetUtcNow();
        await using var cmd = db.CreateCommand($"""
            SELECT coalesce(jsonb_agg(row ORDER BY repeated, priority, due_at, id),'[]')::text
            FROM (
              SELECT {CardJson} AS row, c.id, s.due_at,
                CASE WHEN c.id=@last::uuid THEN 1 ELSE 0 END AS repeated,
                CASE WHEN s.due_at>@now THEN 3 WHEN s.learning THEN 0
                     WHEN s.repetitions>0 THEN 1 ELSE 2 END AS priority
              FROM study.cards c JOIN study.card_schedules s ON s.card_id=c.id
              WHERE c.user_id=@user AND {ReviewEligibility.Sql}
                AND (@deck::uuid IS NULL OR c.deck_id=@deck)
              ORDER BY repeated, priority, s.due_at, c.id LIMIT 50
            ) queue
            """);
        Args(cmd, ("user", user), ("deck", deck), ("last", lastCard), ("now", now),
            ("learnAhead", ReviewEligibility.Cutoff(now)));
        return await Read<Card[]>(cmd, ct) ?? [];
    }
    public Task<ReviewResult> Review(Guid user,Guid card,ReviewInput input,CancellationToken ct)=>Mutate(user,async(c,tx)=>{
        if(input.RequestId==Guid.Empty||!input.Revealed||input.Grade is not (0 or 3 or 4 or 5))throw new LearningError(400,"INVALID_REVIEW","Hãy lật thẻ và chọn Lặp lại, Khó, Tốt hoặc Dễ.");
        await using(var replay=new NpgsqlCommand("SELECT result::text FROM study.review_receipts WHERE user_id=@user AND request_id=@request UNION ALL SELECT result::text FROM study.review_logs WHERE user_id=@user AND request_id=@request LIMIT 1",c,tx)){
            Args(replay,("user",user),("request",input.RequestId));var previous=await Read<ReviewResult>(replay,ct);
            if(previous is not null){if(previous.CardId!=card||previous.Grade!=input.Grade||previous.Version-1!=input.Version)throw new LearningError(409,"REQUEST_REUSED","Mã đánh giá đã dùng cho thao tác khác.");return previous with{Replayed=true};}
        }
        var old=await GetCard(user,card,c,tx,ct);if(old.Version!=input.Version)throw new LearningError(409,"CARD_CHANGED","Thẻ đã được cập nhật ở tab khác. Hãy tải lại hàng đợi.");
        var now=clock.GetUtcNow();if(!ReviewEligibility.Includes(old.DueAt,old.Learning,now))throw new LearningError(409,"NOT_DUE","Thẻ chưa đến hạn ôn.");
        var zone=await Zone(user,c,tx,ct);var before=new Schedule(old.Repetitions,old.IntervalDays,old.Ease,old.DueAt,old.Learning);var after=Sm2Scheduler.Grade(before,input.Grade,now,zone);
        var result=new ReviewResult(card,input.Grade,old.Version+1,after);
        await using(var update=new NpgsqlCommand("UPDATE study.card_schedules SET repetitions=@reps,interval_days=@days,ease=@ease,due_at=@due,learning=@learning WHERE card_id=@id AND user_id=@user; UPDATE study.cards SET version=version+1,updated_at=@now WHERE id=@id AND user_id=@user;",c,tx)){
            Args(update,("id",card),("user",user),("reps",after.Repetitions),("days",after.IntervalDays),("ease",after.Ease),("due",after.DueAt),("learning",after.Learning),("now",now));await update.ExecuteNonQueryAsync(ct);
        }
        await using var receipt = new NpgsqlCommand("""
            INSERT INTO study.review_receipts(card_id,user_id,request_id,result)
            VALUES(@card,@user,@request,@result)
            ON CONFLICT(card_id) DO UPDATE SET request_id=excluded.request_id,result=excluded.result;
            INSERT INTO study.review_days(user_id,local_day,review_count) VALUES(@user,@day,1)
            ON CONFLICT(user_id,local_day) DO UPDATE SET review_count=study.review_days.review_count+1;
            """, c, tx);
        Args(receipt, ("user", user), ("card", card), ("request", input.RequestId), ("day", StudyClock.LocalDate(now,zone)));
        receipt.Parameters.AddWithValue("result", NpgsqlDbType.Jsonb, JsonSerializer.Serialize(result, Json));
        await receipt.ExecuteNonQueryAsync(ct);
        return result;
    },ct);
    // Use the saved time zone for accounts that set it before reminders were retired.
    private static async Task<TimeZoneInfo> Zone(Guid user,NpgsqlConnection c,NpgsqlTransaction? tx,CancellationToken ct){await using var cmd=new NpgsqlCommand("SELECT time_zone FROM study.reminder_settings WHERE user_id=@user",c,tx);Args(cmd,("user",user));return StudyValidation.Zone(await cmd.ExecuteScalarAsync(ct) as string??"Asia/Ho_Chi_Minh");}
    public async Task<JsonElement> Stats(Guid user,CancellationToken ct,Guid? deck=null)
    {
        await using var connection=await db.OpenConnectionAsync(ct);var zone=await Zone(user,connection,null,ct);var now=clock.GetUtcNow();var today=StudyClock.LocalDate(now,zone);
        await using var cmd=new NpgsqlCommand($"""
            WITH schedules AS (
              SELECT s.* FROM study.card_schedules s JOIN study.cards c ON c.id=s.card_id
              WHERE s.user_id=@user AND (@deck::uuid IS NULL OR c.deck_id=@deck)
            )
            SELECT jsonb_build_object(
              'cards',(SELECT count(*) FROM schedules),
              'decks',(SELECT count(*) FROM study.decks WHERE user_id=@user),
              'due',(SELECT count(*) FROM schedules s WHERE {ReviewEligibility.Sql}),
              'nextDueAt',(SELECT min(s.due_at) FROM schedules s WHERE NOT {ReviewEligibility.Sql}),
              'timeZone',@zone,
              'reviewedToday',coalesce((SELECT review_count FROM study.review_days WHERE user_id=@user AND local_day=@day),0),
              'totalReviews',coalesce((SELECT sum(review_count) FROM study.review_days WHERE user_id=@user),0),
              'lookupCount',(SELECT count(*) FROM auth.lookup_history WHERE user_id=@user),
              'dailyReviews',coalesce((SELECT jsonb_agg(jsonb_build_object('date',to_char(local_day,'YYYY-MM-DD'),'count',review_count) ORDER BY local_day ASC) FROM
                  (SELECT local_day,review_count FROM study.review_days WHERE user_id=@user AND local_day>=@chartStart ORDER BY local_day ASC) r),'[]'),
              'studyDays',coalesce((SELECT jsonb_agg(local_day ORDER BY local_day DESC) FROM
                  (SELECT local_day FROM study.review_days WHERE user_id=@user ORDER BY local_day DESC LIMIT 3660) d),'[]'))::text
            """,connection);Args(cmd,("user",user),("deck",deck),("now",now),("learnAhead",ReviewEligibility.Cutoff(now)),("day",today),("chartStart",today.AddDays(-89)),("zone",zone.Id));var raw=await Read<JsonElement>(cmd,ct);
        var days=raw.GetProperty("studyDays").EnumerateArray().Select(d=>DateOnly.Parse(d.GetString()!,System.Globalization.CultureInfo.InvariantCulture)).ToHashSet();
        var cursor=days.Contains(today)?today:today.AddDays(-1);var streak=0;while(days.Contains(cursor)){streak++;cursor=cursor.AddDays(-1);}
        var longestStreak=0;var run=0;DateOnly? prevDay=null;
        foreach(var d in days.OrderBy(x=>x)){run=prevDay is not null && d==prevDay.Value.AddDays(1)?run+1:1;if(run>longestStreak)longestStreak=run;prevDay=d;}
        var result=System.Text.Json.Nodes.JsonNode.Parse(raw.GetRawText())!;
        result["streak"]=streak;
        result["longestStreak"]=longestStreak;
        result["today"]=today.ToString("yyyy-MM-dd");
        return JsonSerializer.SerializeToElement(result,Json);
    }
}
