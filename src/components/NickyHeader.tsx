import React from "react";
import { Brain, Sparkles, HelpCircle } from "lucide-react";

interface NickyHeaderProps {
  onOpenHelp: () => void;
}

export default function NickyHeader({ onOpenHelp }: NickyHeaderProps) {
  return (
    <header className="w-full bg-amber-50 border-b-4 border-slate-900 py-4 px-6 md:px-12 flex flex-col sm:flex-row justify-between items-center gap-4">
      <div className="flex items-center gap-3">
        <div className="bg-amber-400 p-2.5 rounded-xl border-3 border-slate-900 shadow-[3px_3px_0px_0px_rgba(15,23,42,1)] animate-bounce-slow">
          <Brain className="w-8 h-8 text-slate-900" />
        </div>
        <div>
          <h1 className="text-2xl md:text-3xl font-extrabold text-slate-900 tracking-tight flex items-center gap-2">
            Computational Neuroscience Lab
            <span className="text-xs bg-indigo-500 text-white font-mono uppercase px-2 py-0.5 rounded-full border-2 border-slate-900">
              Interactive Playable Model
            </span>
          </h1>
          <p className="text-sm font-semibold text-slate-600">
            Inspired by Nicky Case • Play with virtual brains to see how thinking emerges!
          </p>
        </div>
      </div>

      <div className="flex gap-3">
        <button
          onClick={onOpenHelp}
          className="bg-sky-300 hover:bg-sky-400 text-slate-900 px-4 py-2 rounded-xl font-bold border-3 border-slate-900 shadow-[3px_3px_0px_0px_rgba(15,23,42,1)] hover:translate-x-[1px] hover:translate-y-[1px] hover:shadow-[2px_2px_0px_0px_rgba(15,23,42,1)] transition-all flex items-center gap-2 text-sm cursor-pointer"
        >
          <HelpCircle className="w-4 h-4" />
          How to Play
        </button>

        <div className="bg-emerald-300 text-slate-900 px-4 py-2 rounded-xl font-bold border-3 border-slate-900 shadow-[3px_3px_0px_0px_rgba(15,23,42,1)] flex items-center gap-2 text-sm select-none">
          <Sparkles className="w-4 h-4 text-slate-900 animate-pulse" />
          Spiking Neural Sim
        </div>
      </div>
    </header>
  );
}
