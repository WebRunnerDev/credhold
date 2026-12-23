// The only module that may talk to the vault encryption SDK (ADR 0001). It is empty until the SDK
// is added; the server must never import it, because the server decrypts nothing.
export {};
