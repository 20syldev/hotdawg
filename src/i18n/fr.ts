import type { Messages } from "./messages.ts";

export const fr: Messages = {
    tabs: ["Vue", "CPU", "Mémoire", "Disque", "Réseau", "Processus"],
    moods: {
        calm: {
            label: "tout va bien",
            phrases: [
                "rien à signaler, le chien prend son café",
                "calme plat, le chien en profite",
                "la pièce est fraîche, le café aussi",
            ],
        },
        hot: {
            label: "c'est fine.",
            phrases: [
                "ça chauffe un peu, mais c'est fine",
                "il fait un peu chaud, c'est fine",
                "le ventilo travaille, c'est fine",
            ],
        },
        crit: {
            label: "ce n'est PAS fine",
            phrases: [
                "la pièce est en feu, le chien reste calme",
                "tout brûle, le chien sirote son café",
                "ça grimpe, le chien ne bouge pas",
            ],
        },
    },
    banner: {
        temp: (deg) => `ce n'est PAS fine · ${deg} °C · ferme quelque chose`,
        load: (percent) => `ce n'est PAS fine · CPU à ${percent} % · ferme quelque chose`,
        memory: (percent) => `ce n'est PAS fine · mémoire à ${percent} % · ferme quelque chose`,
    },
    labels: {
        cores: "cœurs",
        load: "charge",
        loadGlobal: "charge globale",
        ram: "RAM",
        swap: "SWAP",
        disk: "DISK",
        temp: "TEMP",
        gpu: "GPU",
        freq: "fréq",
        battery: "batterie",
        charging: "en charge",
        left: (minutes) =>
            `${Math.floor(minutes / 60)} h ${String(minutes % 60).padStart(2, "0")} restantes`,
        historic: "historique",
        used: "utilisée",
        cache: "cache",
        free: "libre",
        biggest: "les plus gourmands",
        top: "top",
        read: "lecture",
        write: "écriture",
        io: "entrées / sorties",
        receive: "réception",
        send: "envoi",
        peak: "pic",
        interfaces: "interfaces",
        down: "déconnectée",
        total: "total",
        pid: "PID",
        name: "NOM",
        cpu: "CPU",
        mem: "MÉM",
        port: "PORT",
        since: "DEPUIS",
        project: "PROJET",
        startedBy: "LANCÉ PAR",
        listening: "Ports à l'écoute",
        ports_n: (count) => (count === 1 ? "1 port" : `${count} ports`),
        alone: "resté seul",
        alone_n: (count) =>
            count === 0
                ? "aucun resté seul"
                : `${count} ${count === 1 ? "resté seul" : "restés seuls"}`,
        held: (size) => `${size} retenus`,
        freeOf: (free, total) => `${free} libres sur ${total}`,
        noPorts: "aucun port à l'écoute, le chien s'ennuie",
        portsPending: "en pause, les ports ne sont pas encore lus",
        unavailable: "indisponible sur ce système",
        tooSmall: "terminal trop petit",
        cores_n: (count) => `${count} cœurs`,
        confirmKill: (name, pid) => `terminer ${name} (${pid}) ?`,
        confirmKillPorts: (name, pid, ports, count) =>
            `terminer ${name} (${count === 1 ? "port" : "ports"} ${ports}, pid ${pid}) ?`,
        killed: (name) => `${name} terminé`,
        killFailed: (name) => `impossible de terminer ${name}`,
    },
    keys: {
        quit: "quitter",
        pause: "pause",
        tabs: "onglets",
        goto: "aller",
        help: "aide",
        sort: "trier",
        pick: "choisir",
        kill: "terminer",
        ports: "ports",
        procs: "processus",
        yes: "oui",
        no: "non",
        close: "fermer",
    },
    help: {
        title: "Aide",
        lines: [
            ["← →, tab", "changer d'onglet"],
            ["1-6", "aller à un onglet"],
            ["↑ ↓, pgup pgdn", "choisir un processus ou un port"],
            ["l", "passer des processus aux ports, et retour"],
            ["s", "trier les processus (CPU, mémoire, nom)"],
            ["k", "terminer le processus ou le port choisi, à confirmer"],
            ["p", "pause"],
            ["?", "cette aide"],
            ["q, ctrl+c", "quitter"],
        ],
    },
    cli: {
        usage: `Usage : hotdawg [options]

Un moniteur système au second degré : cœurs, charge, mémoire, disque, réseau,
et un chien qui garde son calme pendant que la pièce brûle.

Options :
  --once                affiche une image puis quitte
  --json                affiche les mesures en JSON puis quitte
  --interval <ms>       période des mesures (défaut 1000, minimum 250)
  --no-anim             coupe les animations (pouls, flammes)
  --hot-temp <°C>       température du passage à « c'est fine. » (défaut 75)
  --crit-temp <°C>      température du passage à « ce n'est PAS fine » (défaut 90)
  --lang <fr|en>        langue de l'interface
  --theme <dark|light>  palette à utiliser, sans demander son fond au terminal
  -h, --help            affiche cette aide
  -v, --version         affiche la version

Variables : HOTDAWG_LANG, HOTDAWG_THEME, HOTDAWG_ASCII=1, NO_COLOR, NO_UPDATE_NOTIFIER.`,
        unknownOption: (option) => `option inconnue : ${option}`,
        missingValue: (option) => `${option} attend une valeur`,
        invalidValue: (option, value) => `valeur invalide pour ${option} : ${value}`,
        notTerminal: "un terminal est nécessaire ; utilisez --once ou --json dans un tube.",
        updateAvailable: (latest, current) =>
            `La ${latest} est disponible, vous avez la ${current} :`,
        exit: {
            calm: "tout va bien, à la prochaine.",
            hot: "ça chauffait un peu, mais c'est fine.",
            crit: "la pièce brûlait, le chien est resté calme.",
        },
    },
};
