// Checks a Sparkle EdDSA signature. Usage: swift verify-ed-signature.swift <public key> <signature> <file>
import CryptoKit
import Foundation

let args = CommandLine.arguments
guard args.count == 4,
  let keyData = Data(base64Encoded: args[1]),
  let signature = Data(base64Encoded: args[2]),
  let file = FileManager.default.contents(atPath: args[3])
else {
  FileHandle.standardError.write(Data("usage: verify-ed-signature <public key> <signature> <file>\n".utf8))
  exit(2)
}
let key = try Curve25519.Signing.PublicKey(rawRepresentation: keyData)
guard key.isValidSignature(signature, for: file) else {
  FileHandle.standardError.write(Data("The signature does not match SUPublicEDKey.\n".utf8))
  exit(1)
}
print("Signature matches SUPublicEDKey.")
