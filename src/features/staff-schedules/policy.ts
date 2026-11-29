import { z } from "zod";
import { parseBusinessLocalDateTime } from "@/features/business-days/business-day-time";
export class ScheduleError extends Error { constructor(message="シフトを処理できません。入力と最新の記録を確認してください。"){super(message);} }
export const scheduleDate=z.string().regex(/^\d{4}-\d\d-\d\d$/).refine(v=>{const d=new Date(v+"T00:00:00Z");return Number.isFinite(d.getTime())&&d.toISOString().slice(0,10)===v&&v>="2020-01-01"&&v<="2100-12-31";});
export const localDate=z.string().regex(/^\d{4}-\d\d-\d\dT\d\d:\d\d$/);
export const planRow=z.object({businessDate:scheduleDate,staffId:z.string().min(1).max(200),staffName:z.string().max(200).default(""),startedAtLocal:localDate,endedAtLocal:localDate,autoJoin:z.boolean()}).strict();
export type PlanRow=z.infer<typeof planRow>;
export const savePlanInput=planRow.extend({id:z.string().min(1).max(200).optional(),expectedRevision:z.number().int().min(0),requestKey:z.uuid(),reason:z.string().trim().min(1).max(300)});
export const cancelPlanInput=z.object({id:z.string().min(1).max(200),expectedRevision:z.number().int().min(1),requestKey:z.uuid(),reason:z.string().trim().min(1).max(300)});
export const CSV_HEADERS=["営業日","スタッフID","スタッフ名","開始日時","終了日時","自動待機"] as const;
export function planTimes(row:PlanRow,timezone:string){
 try{const start=parseBusinessLocalDateTime(row.startedAtLocal,timezone),end=parseBusinessLocalDateTime(row.endedAtLocal,timezone);
 if(end<=start||end.getTime()-start.getTime()>24*3600000)throw new ScheduleError("予定終了は開始より後、勤務予定は24時間以内にしてください。");
 const startDay=row.startedAtLocal.slice(0,10),next=new Date(row.businessDate+"T00:00:00Z");next.setUTCDate(next.getUTCDate()+1);
 if(startDay!==row.businessDate&&startDay!==next.toISOString().slice(0,10))throw new ScheduleError("開始日は営業日当日、または深夜の翌日を指定してください。");
 return{startedAt:start,endedAt:end};}catch(e){if(e instanceof ScheduleError)throw e;throw new ScheduleError("存在しない日時、または店舗で一意に決まらない日時です。");}
}
export function parseScheduleCsv(text:string):{rows:PlanRow[];errors:string[]}{
 const errors:string[]=[],records:string[][]=[];let row:string[]=[],cell="",quoted=false,closed=false;
 if(Buffer.byteLength(text,"utf8")>262144)return{rows:[],errors:["CSVは256KB以下にしてください。"]};
 text=text.replace(/^\uFEFF/,"");if(text.includes("\0"))return{rows:[],errors:["CSVに使用できない文字があります。"]};
 const pushCell=()=>{row.push(cell);cell="";closed=false;},pushRow=()=>{pushCell();if(row.some(v=>v!==""))records.push(row);row=[];};
 for(let i=0;i<text.length;i++){const ch=text[i];if(quoted){if(ch==='"'){if(text[i+1]==='"'){cell+='"';i++;}else{quoted=false;closed=true;}}else cell+=ch;continue;}
 if(ch==='"'){if(cell||closed)return{rows:[],errors:["CSVの引用符の位置を確認してください。"]};quoted=true;}
 else if(ch===",")pushCell();else if(ch==="\n"||ch==="\r"){if(ch==="\r"&&text[i+1]==="\n")i++;pushRow();}
 else{if(closed)return{rows:[],errors:["CSVの引用符の後に余分な文字があります。"]};cell+=ch;}
 if(records.length>501)return{rows:[],errors:["CSVは500件までにしてください。"]};}
 if(quoted)return{rows:[],errors:["CSVの引用符が閉じていません。"]};if(cell||row.length||closed)pushRow();
 if(JSON.stringify(records.shift())!==JSON.stringify(CSV_HEADERS))return{rows:[],errors:["指定のテンプレートの6列を、そのままの順番で使用してください。給与の列は取り込めません。"]};
 if(!records.length)return{rows:[],errors:["取り込む予定がありません。"]};if(records.length>500)return{rows:[],errors:["CSVは500件までにしてください。"]};
 const rows:PlanRow[]=[];records.forEach((r,i)=>{const auto=r[5]?.trim(),input={businessDate:r[0]?.trim(),staffId:r[1]?.trim(),staffName:r[2]?.trim()??"",startedAtLocal:r[3]?.trim().replace(" ","T"),endedAtLocal:r[4]?.trim().replace(" ","T"),autoJoin:auto==="1"};
 const parsed=planRow.safeParse(input);if(r.length!==6||!["0","1"].includes(auto)||!parsed.success)errors.push((i+2)+"行目：営業日・スタッフID・日時・自動待機（1/0）を確認してください。");else rows.push(parsed.data);});
 return{rows,errors};
}
