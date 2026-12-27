using System.Text;
namespace Kotoba.Core.Learning;

public static class CardCsv
{
    private static readonly string[] Header=["front","reading","back","example","translation","entryId","senseId"];
    private static bool Formula(string s)=>s.TrimStart().StartsWith('=')||s.TrimStart().StartsWith('+')||s.TrimStart().StartsWith('-')||s.TrimStart().StartsWith('@')||s.StartsWith('\t')||s.StartsWith('\r');
    private static string Protect(string s)=>s.StartsWith('\'')||Formula(s)?"'"+s:s;
    private static string Unprotect(string s)=>s.StartsWith('\'')&&(s.StartsWith("''")||Formula(s[1..]))?s[1..]:s;
    private static string Escape(string s)=>"\""+Protect(s).Replace("\"","\"\"")+"\"";
    public static string Export(IEnumerable<Card> cards)
    {
        var text=new StringBuilder("\uFEFF"+string.Join(',',Header)+"\r\n");
        foreach(var c in cards)text.AppendLine(string.Join(',',new[]{c.Front,c.Reading,c.Back,c.Example,c.Translation,c.EntryId?.ToString()??"",c.SenseId?.ToString()??""}.Select(Escape)));
        return text.ToString();
    }
    public static CsvCard[] Parse(string csv)
    {
        if(csv is null)throw new LearningError(400,"INVALID_CSV","Chưa có nội dung CSV.");
        if(csv.Length>10_000_000)throw new LearningError(400,"CSV_TOO_LARGE","CSV tối đa 10 MB và 5.000 thẻ.");
        csv=csv.TrimStart('\uFEFF');var rows=new List<string[]>();var cells=new List<string>();var cell=new StringBuilder();bool quoted=false,closed=false;
        void EndCell(){cells.Add(Unprotect(cell.ToString()));cell.Clear();closed=false;}
        void EndRow(){EndCell();if(cells.Any(s=>s.Length>0))rows.Add(cells.ToArray());cells.Clear();if(rows.Count>5001)throw new LearningError(400,"CSV_TOO_LARGE","Mỗi lần nhập tối đa 5.000 thẻ.");}
        for(var i=0;i<csv.Length;i++)
        {
            var c=csv[i];
            if(quoted){if(c=='"'){if(i+1<csv.Length&&csv[i+1]=='"'){cell.Append('"');i++;}else{quoted=false;closed=true;}}else cell.Append(c);continue;}
            if(c==',' ){EndCell();continue;}if(c is '\r' or '\n'){if(c=='\r'&&i+1<csv.Length&&csv[i+1]=='\n')i++;EndRow();continue;}
            if(closed)throw new LearningError(400,"INVALID_CSV","CSV có ký tự sau dấu đóng ngoặc kép.");
            if(c=='"'){if(cell.Length>0)throw new LearningError(400,"INVALID_CSV","Ngoặc kép CSV không hợp lệ.");quoted=true;}else cell.Append(c);
        }
        if(quoted)throw new LearningError(400,"INVALID_CSV","CSV thiếu dấu đóng ngoặc kép.");
        if(cell.Length>0||cells.Count>0||closed)EndRow();
        if(rows.Count==0||!rows[0].SequenceEqual(Header))throw new LearningError(400,"INVALID_CSV","CSV cần đúng các cột: "+string.Join(',',Header));
        return rows.Skip(1).Select((r,i)=>{
            if(r.Length!=7)throw new LearningError(400,"INVALID_CSV",$"Dòng {i+2} phải có 7 cột.");
            Guid? Id(string value){if(value=="")return null;if(Guid.TryParse(value,out var id))return id;throw new LearningError(400,"INVALID_CSV",$"ID không hợp lệ ở dòng {i+2}.");}
            var entry=Id(r[5]);var sense=Id(r[6]);if((entry is null)!=(sense is null))throw new LearningError(400,"INVALID_CSV",$"Dòng {i+2} cần cả entryId và senseId hoặc để trống cả hai.");
            return new CsvCard(StudyValidation.Required(r[0],500,"Mặt trước"),StudyValidation.Optional(r[1],500,"Cách đọc"),StudyValidation.Required(r[2],10000,"Mặt sau"),StudyValidation.Optional(r[3],3000,"Ví dụ"),StudyValidation.Optional(r[4],3000,"Nghĩa ví dụ"),entry,sense);
        }).ToArray();
    }
}
