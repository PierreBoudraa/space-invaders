# Brutus contre l'Invasion

Un shoot'em up dans l'univers **Chats contre Chiens** : les chats de Duc Moustache descendent sur le jardin, rangée après rangée. Brutus défend sa niche à coups d'os.

![Aperçu du jeu](public/screenshots/apercu.png)

## Contrôles

- **← / →** ou **Q / D** : déplacer Brutus
- **Espace / ↑** : lancer un os
- **Mobile** : glisser le doigt pour bouger, le tir est automatique
- **P / Échap** : pause · **M** : couper le son

## Ce qu'il y a dedans

- 5 rangées de chats (10 à 40 points) qui accélèrent quand leurs rangs se vident, avec le « tic-tac » de marche qui s'emballe
- Cartons de déménagement destructibles pixel par pixel
- Capitaine Coco qui traverse le ciel (points mystère)
- Bonus : double os, rafale, collier bouclier, vie
- Toutes les 5 vagues, combat contre **l'Aspirateur** : tirs en éventail et aspiration qui attire Brutus

## Lancer le projet

```bash
npm install
npm run dev
```

## Technique

Next.js + TypeScript, rendu Canvas 2D, boucle à pas fixe à 120 Hz (`requestAnimationFrame`), sons synthétisés en Web Audio. Moteur partagé dans `app/engine`.

## Crédits

- Personnages : planches « Chats contre Chiens » (dossier `dessins`), découpées en sprites dans `public/art`.
- Police : Luckiest Guy, Astigmatic — licence Apache 2.0 (`public/fonts/LuckiestGuy-LICENSE.txt`).
