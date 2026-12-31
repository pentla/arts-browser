import Foundation
import CoreText
// Font advances/kerning only. No page DOM, CSS, benchmark coordinates or images.
let sizes:[CGFloat] = [12,14,16,18,20,22,24,32,48]
let chars=(32...126).compactMap{UnicodeScalar($0)}.map{String($0)}
func width(_ text:String,_ font:CTFont)->Double {
 let line=CTLineCreateWithAttributedString(NSAttributedString(string:text,attributes:[kCTFontAttributeName as NSAttributedString.Key:font]))
 return CTLineGetTypographicBounds(line,nil,nil,nil)
}
func rounded(_ value:Double)->Double {(value*1000000).rounded()/1000000}
var faces:[String:Any]=[:]
for name in ["system-ui","Menlo","Courier","Arial"] {
 var tables:[String:Any]=[:]
 for size in sizes {
  let font=name=="system-ui" ? CTFontCreateUIFontForLanguage(.system,size,nil)! : CTFontCreateWithName((name=="Menlo" ? "Menlo-Regular" : name=="Arial" ? "ArialMT" : "Courier") as CFString,size,nil)
  var advances:[String:Double]=[:],kerning:[String:Double]=[:]
  for char in chars {advances[char]=rounded(width(char,font))}
  for left in chars {for right in chars {let delta=width(left+right,font)-advances[left]!-advances[right]!;if abs(delta)>0.001 {kerning[left+right]=rounded(delta)}}}
  tables[String(Int(size))] = ["postScript":CTFontCopyPostScriptName(font) as String,"ascent":rounded(CTFontGetAscent(font)),"descent":rounded(CTFontGetDescent(font)),"leading":rounded(CTFontGetLeading(font)),"advances":advances,"kerning":kerning]
 }
 faces[name]=tables
}
let data=try JSONSerialization.data(withJSONObject:["provider":"macOS CoreText, Latin printable ASCII metrics; no font outlines","faces":faces],options:[.sortedKeys])
try data.write(to:URL(fileURLWithPath:CommandLine.arguments[1]))
print("Saved generic font metrics: \(data.count) bytes")
