import { useState, useRef, useCallback } from "react";
import { useOfficeStore } from "../store";

const ERROR_MESSAGES: Record<string, string> = {
  invalid_code: "Codigo incorrecto. Verifica con el dueno.",
  no_active_code: "No hay codigo activo. Pide uno al dueno.",
  max_sessions: "Limite de dispositivos alcanzado. Pide al dueno que libere una sesion.",
  ip_blocked: "Demasiados intentos. Espera 5 minutos.",
  code_locked: "Codigo bloqueado por seguridad. El dueno debe regenerar uno nuevo.",
};

const OTP_LENGTH = 6;

export default function RemoteLoginScreen() {
  const theme = useOfficeStore((s) => s.theme);
  const [digits, setDigits] = useState<string[]>(Array(OTP_LENGTH).fill(""));
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const inputRefs = useRef<(HTMLInputElement | null)[]>([]);

  const allFilled = digits.every((d) => d !== "");
  const btnClass = theme === "pixelart" ? "rpg-btn-beige" : "dm-btn";

  const focusInput = useCallback((index: number) => {
    inputRefs.current[index]?.focus();
  }, []);

  const handleChange = useCallback(
    (index: number, value: string) => {
      // Filter to A-Z0-9 only, uppercase
      const char = value.replace(/[^a-zA-Z0-9]/g, "").toUpperCase().slice(-1);
      if (!char) return;

      setDigits((prev) => {
        const next = [...prev];
        next[index] = char;
        return next;
      });
      setError("");

      // Auto-advance to next input
      if (index < OTP_LENGTH - 1) {
        focusInput(index + 1);
      }
    },
    [focusInput],
  );

  const handleKeyDown = useCallback(
    (index: number, e: React.KeyboardEvent<HTMLInputElement>) => {
      if (e.key === "Backspace") {
        if (digits[index]) {
          // Clear current
          setDigits((prev) => {
            const next = [...prev];
            next[index] = "";
            return next;
          });
        } else if (index > 0) {
          // Go back to previous
          focusInput(index - 1);
          setDigits((prev) => {
            const next = [...prev];
            next[index - 1] = "";
            return next;
          });
        }
        e.preventDefault();
      }
    },
    [digits, focusInput],
  );

  const handlePaste = useCallback(
    (e: React.ClipboardEvent) => {
      e.preventDefault();
      const pasted = e.clipboardData
        .getData("text")
        .replace(/[^a-zA-Z0-9]/g, "")
        .toUpperCase()
        .slice(0, OTP_LENGTH);

      if (pasted.length > 0) {
        const next = Array(OTP_LENGTH).fill("");
        for (let i = 0; i < pasted.length; i++) {
          next[i] = pasted[i];
        }
        setDigits(next);
        setError("");
        focusInput(Math.min(pasted.length, OTP_LENGTH - 1));
      }
    },
    [focusInput],
  );

  const clearAndFocus = useCallback(() => {
    setDigits(Array(OTP_LENGTH).fill(""));
    focusInput(0);
  }, [focusInput]);

  const handleSubmit = useCallback(async () => {
    if (!allFilled || loading) return;

    const code = digits.slice(0, 3).join("") + "-" + digits.slice(3).join("");
    setLoading(true);
    setError("");

    try {
      const res = await fetch("/auth/verify", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ code }),
      });

      const data = await res.json();

      if (res.ok && data.sessionToken) {
        useOfficeStore
          .getState()
          .setSession(data.sessionToken, data.sessionId, data.ownerName);
      } else {
        const errorKey = data.error || "invalid_code";
        setError(ERROR_MESSAGES[errorKey] || ERROR_MESSAGES.invalid_code);
        clearAndFocus();
      }
    } catch {
      setError("Error de conexion. Intenta de nuevo.");
      clearAndFocus();
    } finally {
      setLoading(false);
    }
  }, [allFilled, loading, digits, clearAndFocus]);

  return (
    <div className="remote-login-screen">
      <div className="remote-login-card">
        <h2 style={{ marginBottom: "0.5rem" }}>Acceso Remoto</h2>
        <p style={{ color: "var(--color-text-secondary)", fontSize: "var(--font-size-sm)" }}>
          Ingresa el codigo de acceso proporcionado por el dueno.
        </p>

        <div className="otp-input-group" onPaste={handlePaste}>
          {digits.map((digit, i) => (
            <span key={i} style={{ display: "contents" }}>
              {i === 3 && <span className="otp-separator">-</span>}
              <input
                ref={(el) => { inputRefs.current[i] = el; }}
                className="otp-input"
                type="text"
                inputMode="text"
                maxLength={1}
                value={digit}
                onChange={(e) => handleChange(i, e.target.value)}
                onKeyDown={(e) => handleKeyDown(i, e)}
                autoFocus={i === 0}
              />
            </span>
          ))}
        </div>

        {error && <p className="login-error">{error}</p>}

        <button
          className={btnClass}
          style={{
            width: "100%",
            padding: "0.75rem",
            fontSize: "var(--font-size-base)",
            cursor: allFilled && !loading ? "pointer" : "not-allowed",
            opacity: allFilled && !loading ? 1 : 0.5,
          }}
          disabled={!allFilled || loading}
          onClick={handleSubmit}
        >
          {loading ? "Verificando..." : "Verificar Codigo"}
        </button>

        <p className="login-hint">
          Pide el codigo al dueno del proyecto. El codigo expira en 10 minutos.
        </p>
      </div>
    </div>
  );
}
