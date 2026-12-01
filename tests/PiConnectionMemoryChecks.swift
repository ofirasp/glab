import Foundation
final class FakeSecrets:PiSecretStore {
 var values:[String:String]=[:];var fail=false
 func read(_ account:String)->String?{return values[account]}
 func write(_ account:String,_ password:String)throws{if fail{throw NSError(domain:"Test",code:1)};values[account]=password}
 func remove(_ account:String)throws{values.removeValue(forKey:account)}
}
@main struct Checks {
 static func main()throws{
  let suite="GuitarLabConnectionTest."+UUID().uuidString,defaults=UserDefaults(suiteName:suite)!;defer{defaults.removePersistentDomain(forName:suite)}
  let store=FakeSecrets(),memory=PiConnectionMemory(defaults:defaults,secrets:store)
  precondition(memory.load()==nil)
  let synthetic="test-only-secret";try memory.save(target:"user@pi",password:synthetic,enabled:true)
  precondition(memory.enabled && memory.load()?.target=="user@pi" && memory.load()?.password==synthetic)
  precondition(!defaults.dictionaryRepresentation().values.contains{($0 as? String)==synthetic},"The password must never be placed in preferences")
  store.values.removeAll();precondition(memory.enabled && memory.load()==nil,"Unavailable secrets must return to the connection dialog")
  try memory.save(target:"user@pi",password:synthetic,enabled:true);try memory.save(target:"user@other",password:"different",enabled:true)
  precondition(store.values["user@pi"]==nil && memory.load()?.target=="user@other")
  try memory.save(target:"user@other",password:"",enabled:true);precondition(memory.load()?.password=="" && store.values.isEmpty,"SSH key logins can reconnect without storing a password")
  try memory.save(target:"user@other",password:"",enabled:false);precondition(!memory.enabled && memory.load()==nil)
  store.fail=true;do{try memory.save(target:"user@pi",password:synthetic,enabled:true);preconditionFailure("Secret store failure ignored")}catch{};precondition(!memory.enabled)
  print("PASS opt-in login persistence, no plaintext preferences, unavailable-password fallback, target changes, SSH-key login, opt-out cleanup and failed-save recovery (isolated fake secret store)")
 }
}
