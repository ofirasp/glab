import Foundation

enum SongVersions {
 static func stem(_ song:[String:Any])->String {
  let stored=(song["pdfStem"] as? String ?? "").trimmingCharacters(in:.whitespacesAndNewlines)
  return (stored.isEmpty ? song["title"] as? String ?? "":stored).precomposedStringWithCanonicalMapping.trimmingCharacters(in:.whitespacesAndNewlines).lowercased()
 }
 static func role(_ song:[String:Any])->String {
  let value=stem(song)
  if value.hasSuffix("-auto") || value.hasSuffix("-auto-pdf"){return "auto"}
  return value.hasSuffix("-simple") ? "simple":"main"
 }
 static func family(_ song:[String:Any])->String{return stem(song).replacingOccurrences(of:"-(auto-pdf|auto|simple)$",with:"",options:.regularExpression)}
 static func visible(_ songs:[[String:Any]])->[[String:Any]] {
  var mains:[String:Int]=[:]
  for song in songs where role(song)=="main"{mains[family(song),default:0]+=1}
  return songs.filter{role($0)=="main" || mains[family($0),default:0] != 1}
 }
}
