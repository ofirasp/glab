import Foundation

struct LyricStatusPresentation {
 let kind:String
 let text:String
 var buttonTitle:String {kind == "ready" || kind == "outdated" ? "Prepare lyric hints again" : "Prepare lyric hints (English / Hebrew)"}
 static func from(_ context:[String:Any])->LyricStatusPresentation {
  let count=(context["lyricHintCount"] as? NSNumber)?.intValue ?? 0
  switch context["lyricHintStatus"] as? String {
  case "outdated":return LyricStatusPresentation(kind:"outdated",text:"↻ Lyric hints need preparing again")
  case "not-prepared":return LyricStatusPresentation(kind:"none",text:"Lyric hints not prepared")
  default:
   if count>0{return LyricStatusPresentation(kind:"ready",text:"✓ Lyric hints saved on Pi · \(count) matched words")}
   if context["lyricHintCount"] != nil{return LyricStatusPresentation(kind:"none",text:"No current lyric hints saved on Pi")}
   return LyricStatusPresentation(kind:"unknown",text:"Couldn’t check saved lyrics · Refresh to retry")
  }
 }
}
