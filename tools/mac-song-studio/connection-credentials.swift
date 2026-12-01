import Foundation
import Security

protocol PiSecretStore {
 func read(_ account:String)->String?
 func write(_ account:String,_ password:String)throws
 func remove(_ account:String)throws
}
struct PiKeychain:PiSecretStore {
 let service="local.guitarlab.songstudio.pi-login"
 func query(_ account:String)->[String:Any]{return [kSecClass as String:kSecClassGenericPassword,kSecAttrService as String:service,kSecAttrAccount as String:account,kSecUseAuthenticationUI as String:kSecUseAuthenticationUIFail]}
 func read(_ account:String)->String?{var q=query(account);q[kSecReturnData as String]=true;q[kSecMatchLimit as String]=kSecMatchLimitOne;var item:CFTypeRef?;guard SecItemCopyMatching(q as CFDictionary,&item)==errSecSuccess,let data=item as? Data else{return nil};return String(data:data,encoding:.utf8)}
 func check(_ status:OSStatus)throws{if status != errSecSuccess && status != errSecItemNotFound{throw NSError(domain:NSOSStatusErrorDomain,code:Int(status),userInfo:[NSLocalizedDescriptionKey:"The password could not be saved in macOS Keychain."])}}
 func write(_ account:String,_ password:String)throws{
  let q=query(account),data=Data(password.utf8);let status=SecItemUpdate(q as CFDictionary,[kSecValueData as String:data] as CFDictionary)
  if status==errSecItemNotFound{var add=q;add[kSecValueData as String]=data;add[kSecAttrLabel as String]="Guitar Lab Pi login · "+account;try check(SecItemAdd(add as CFDictionary,nil))}else{try check(status)}
 }
 func remove(_ account:String)throws{try check(SecItemDelete(query(account) as CFDictionary))}
}
struct SavedPiLogin {let target:String;let password:String}
final class PiConnectionMemory {
 let defaults:UserDefaults;let secrets:PiSecretStore
 init(defaults:UserDefaults = .standard,secrets:PiSecretStore = PiKeychain()){self.defaults=defaults;self.secrets=secrets}
 var enabled:Bool{return defaults.bool(forKey:"RememberPiLogin")}
 func load()->SavedPiLogin?{
  guard enabled,let target=defaults.string(forKey:"SavedPiTarget"),!target.isEmpty else{return nil}
  if defaults.bool(forKey:"SavedPiUsesSSHKey"){return SavedPiLogin(target:target,password:"")}
  guard let password=secrets.read(target) else{return nil};return SavedPiLogin(target:target,password:password)
 }
 func forget()throws{let old=defaults.string(forKey:"SavedPiTarget");defaults.set(false,forKey:"RememberPiLogin");defaults.removeObject(forKey:"SavedPiTarget");defaults.removeObject(forKey:"SavedPiUsesSSHKey");if let old=old{try secrets.remove(old)}}
 func save(target:String,password:String,enabled:Bool)throws{
  guard enabled else{try forget();return}
  do{
   if password.isEmpty{try secrets.remove(target)}else{try secrets.write(target,password)}
   if let previous=defaults.string(forKey:"SavedPiTarget"),previous != target{try secrets.remove(previous)}
  }catch{defaults.set(false,forKey:"RememberPiLogin");throw error}
  defaults.set(target,forKey:"SavedPiTarget");defaults.set(password.isEmpty,forKey:"SavedPiUsesSSHKey");defaults.set(true,forKey:"RememberPiLogin")
 }
}
