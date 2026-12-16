"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Mail, MessageCircle, Send, Ticket, X } from "lucide-react";
import { answerFaq, FAQ_CHIPS } from "@/lib/landing-faq";
import { cn } from "@/components/ui";

interface ChatMessage {
  role: "bot" | "user";
  text: string;
}

/**
 * Bulle de support flottante (pages publiques, masquée sur /admin).
 * Assistant FAQ automatique → escalation vers un vrai canal
 * (ticket / e-mail). Aucun agent fictif, aucune présence simulée.
 */
export function SupportChat() {
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  const [messages, setMessages] = useState<ChatMessage[]>([
    {
      role: "bot",
      text: "Bonjour 👋 Je suis l'assistant MGX. Choisissez une question rapide ou écrivez la vôtre — pour un cas concret, je vous oriente vers un ticket suivi.",
    },
  ]);
  const [input, setInput] = useState("");
  const [typing, setTyping] = useState(false);
  const scrollRef = useRef<HTMLDivElement>(null);
  const timers = useRef<number[]>([]);

  // Ouverture depuis un bouton "Support" de la page d'accueil
  useEffect(() => {
    const handler = () => setOpen(true);
    window.addEventListener("mgx:open-chat", handler);
    return () => window.removeEventListener("mgx:open-chat", handler);
  }, []);

  useEffect(() => {
    return () => timers.current.forEach((t) => window.clearTimeout(t));
  }, []);

  useEffect(() => {
    scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight, behavior: "smooth" });
  }, [messages, typing, open]);

  if (pathname?.startsWith("/admin")) return null;

  function ask(question: string) {
    const text = question.trim();
    if (!text || typing) return;
    setMessages((m) => [...m, { role: "user", text }]);
    setInput("");
    setTyping(true);
    const t = window.setTimeout(() => {
      setMessages((m) => [...m, { role: "bot", text: answerFaq(text) }]);
      setTyping(false);
    }, 700);
    timers.current.push(t);
  }

  return (
    <>
      {/* Bulle */}
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-label={open ? "Fermer le support" : "Ouvrir le support"}
        className="fixed bottom-20 right-4 z-50 flex h-14 w-14 items-center justify-center rounded-full bg-accent-600 text-white shadow-lg shadow-accent-600/30 transition hover:bg-accent-500 md:bottom-6 md:right-6"
      >
        <span className="absolute inset-0 rounded-full bg-accent-400/40 mgx-pulse-ring" aria-hidden />
        {open ? <X size={24} /> : <MessageCircle size={24} />}
      </button>

      {/* Panneau */}
      {open && (
        <div className="fixed bottom-36 right-4 z-50 flex h-[26rem] w-[calc(100vw-2rem)] max-w-sm flex-col overflow-hidden rounded-2xl border border-slate-700 bg-slate-900 shadow-2xl shadow-black/50 mgx-bounce-in md:bottom-24 md:right-6">
          <div className="flex items-center gap-3 border-b border-slate-800 bg-slate-950/80 px-4 py-3">
            <span className="relative flex h-9 w-9 items-center justify-center rounded-full bg-accent-600/20 text-xs font-black text-accent-400">
              MG
              <span className="absolute -bottom-0.5 -right-0.5 h-2.5 w-2.5 rounded-full bg-emerald-400" />
            </span>
            <div>
              <p className="text-sm font-bold text-slate-50">Support MGX</p>
              <p className="text-[11px] text-slate-500">Assistant FAQ · réponse immédiate</p>
            </div>
          </div>

          <div ref={scrollRef} className="flex-1 space-y-3 overflow-y-auto px-4 py-3">
            {messages.map((m, i) => (
              <div
                key={i}
                className={cn(
                  "max-w-[85%] rounded-2xl px-3.5 py-2.5 text-sm leading-relaxed",
                  m.role === "bot"
                    ? "rounded-bl-sm bg-slate-800 text-slate-200"
                    : "ml-auto rounded-br-sm bg-accent-600 text-white",
                )}
              >
                {m.text}
              </div>
            ))}
            {typing && (
              <div className="w-fit rounded-2xl rounded-bl-sm bg-slate-800 px-4 py-3">
                <span className="inline-flex gap-1">
                  <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-slate-400 [animation-delay:0ms]" />
                  <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-slate-400 [animation-delay:150ms]" />
                  <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-slate-400 [animation-delay:300ms]" />
                </span>
              </div>
            )}
          </div>

          {/* Questions rapides */}
          <div className="flex flex-wrap gap-1.5 border-t border-slate-800 px-3 pt-2.5">
            {FAQ_CHIPS.map((c) => (
              <button
                key={c.label}
                type="button"
                onClick={() => ask(c.ask)}
                disabled={typing}
                className="rounded-full border border-slate-700 bg-slate-950 px-2.5 py-1 text-[11px] font-medium text-slate-300 transition hover:border-accent-500 hover:text-accent-300 disabled:opacity-50"
              >
                {c.label}
              </button>
            ))}
          </div>

          {/* Canaux réels */}
          <div className="flex items-center gap-2 px-3 pb-1 pt-2 text-[11px]">
            <Link
              href="/support"
              className="flex flex-1 items-center justify-center gap-1.5 rounded-lg bg-accent-600/15 py-1.5 font-bold text-accent-300 transition hover:bg-accent-600/25"
            >
              <Ticket size={13} /> Ouvrir un ticket
            </Link>
            <a
              href="mailto:support@mg-exchange.example"
              aria-label="E-mail support"
              className="rounded-lg border border-slate-700 p-1.5 text-slate-400 transition hover:text-slate-200"
            >
              <Mail size={14} />
            </a>
          </div>

          {/* Saisie */}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              ask(input);
            }}
            className="flex gap-2 border-t border-slate-800 bg-slate-950/60 px-3 py-2.5"
          >
            <input
              className="input flex-1 !py-2"
              placeholder="Votre question…"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              aria-label="Votre question"
            />
            <button
              type="submit"
              disabled={typing || !input.trim()}
              aria-label="Envoyer"
              className="rounded-xl bg-accent-600 px-3 text-white transition hover:bg-accent-500 disabled:opacity-40"
            >
              <Send size={16} />
            </button>
          </form>
        </div>
      )}
    </>
  );
}
