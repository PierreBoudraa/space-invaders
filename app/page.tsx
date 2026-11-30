"use client";

import GameShell from "./components/GameShell";
import { createInvasion } from "./game/invasion";

export default function Home() {
  return (
    <GameShell
      title="Brutus contre l'Invasion"
      subtitle="Les chats de Duc Moustache descendent sur le jardin, rangée après rangée. Brutus défend sa niche à coups d'os… et l'Aspirateur rôde."
      storageKey="invasion"
      accent="#ffcf3f"
      heroes={["cat-crown", "hero-brutus", "cat-monocle", "hero-aspirateur"]}
      controls={[
        ["← → / Q D", "Déplacer Brutus"],
        ["Espace / ↑", "Lancer un os"],
        ["Doigt", "Glisser pour bouger, tir auto"],
        ["P / Échap", "Pause"],
      ]}
      create={createInvasion}
    />
  );
}
