import { Translations } from './en';

/** The Hungarian texts: every key of the English file (a missing one does not compile). */
export const hu: Translations = {
  'app.name': 'Gameboard',

  'common.cancel': 'Mégse',
  'common.close': 'Bezárás',
  'common.language': 'Nyelv',
  'common.loading': 'Betöltés…',
  'common.tryAgain': 'Újra',

  'live.reconnecting': 'Újracsatlakozás…',
  'live.reconnecting.screen':
    'Az eredményjelző elvesztette a kapcsolatot a Gameboard szerverrel. Egy pont sem vész el, amint visszajön a kapcsolat, minden frissül.',
  'live.reconnecting.team':
    'Ez a telefon elvesztette a kapcsolatot a Gameboard szerverrel. A beírt pontokat a telefon megőrzi, és elküldi, amint visszajön a kapcsolat. Ellenőrizd, hogy a telefon az esemény Wi-Fi-hálózatán van-e.',
  'live.reconnecting.referee':
    'Ez a telefon elvesztette a kapcsolatot a Gameboard szerverrel. Semmi sem vész el, amit megerősítettél. Ellenőrizd, hogy a telefon az esemény Wi-Fi-hálózatán van-e.',
  'live.reconnecting.admin':
    'Ez az oldal elvesztette a kapcsolatot a Gameboard szerverrel. Amint visszajön a kapcsolat, minden frissül.',
  'live.retryIn': '{attempt}. próbálkozás · újra {seconds} mp múlva',
  'live.connecting': '{attempt}. próbálkozás · kapcsolódás…',
  'live.signedOut.title': 'Bejelentkeztek egy másik telefonon',
  'live.signedOut.team':
    '{team}: a csapatot megnyitották egy másik telefonon a csapat PIN-kódjával, ezért ez a telefon kijelentkezett. Egyszerre csak egy telefon irányíthat egy csapatot. Ha a szervező visszaállította a csapat PIN-kódját, a következő telefon új PIN-t állít be.',
  'live.signedOut.referee':
    'Valaki egy másik telefonon belépett játékvezetőként, ezért ez a telefon kijelentkezett. Egyszerre csak egy telefon lehet játékvezető. Ha a szervező visszaállította a játékvezetői PIN-kódot, az újra lesz szükséged.',
  'live.signedOut.anyTeam':
    'A csapatot megnyitották egy másik telefonon a csapat PIN-kódjával, ezért ez a telefon kijelentkezett. Egyszerre csak egy telefon irányíthat egy csapatot. Ha a szervező visszaállította a csapat PIN-kódját, a következő telefon új PIN-t állít be.',
  'live.ended.title': 'Kijelentkeztél',
  'live.ended.team':
    'A szervező visszaállította a csapat PIN-kódját, vagy a csapatot eltávolították az eseményből. Jelentkezz be újra: visszaállítás után a következő telefon új PIN-t állít be.',
  'live.ended.referee':
    'A szervező visszaállította a játékvezetői PIN-kódot. Jelentkezz be újra: a következő telefon, amely megnyitja a játékvezetői linket, új PIN-t állít be.',
  'live.ended.admin':
    'Az admin PIN-kódot visszaállították a Gameboard beállításaiban. A szerkesztést az új PIN-kóddal oldhatod fel.',
  'live.invalid':
    'Ez a bejelentkezés nem érvényes ehhez az eseményhez ezen a szerveren. Jelentkezz be újra.',
  'live.eventGone.title': 'Az esemény nem található',
  'live.eventGone.text': 'Eltávolították, vagy hibás a link. Kérd el a QR-kódot a szervezőtől.',
  'live.signInAgain': 'Bejelentkezés újra',
  'live.toLibrary': 'Játékok és események',

  'slide.done': 'Megerősítve',
  'slide.busy': 'Küldés…',

  'pin.digitsEntered': { one: '1 számjegy megadva', other: '{count} számjegy megadva' },
  'pin.digit': 'Számjegy: {digit}',
  'pin.delete': 'Számjegy törlése',
  'pin.keypad': 'PIN-billentyűzet',

  'errors.network':
    'Nincs kapcsolat a Gameboard szerverrel. Ellenőrizd, hogy az eszköz az esemény Wi-Fi-hálózatán van-e, és próbáld újra.',
  'errors.unknown': 'Valami hiba történt ({code}). Próbáld újra.',
  'errors.request.invalid':
    'A szerver nem tudta értelmezni a kérést. Töltsd újra az oldalt, és próbáld újra.',
  'errors.event.notFound': 'Az esemény nem található. Eltávolították, vagy hibás a link.',
  'errors.session.required': 'Előbb jelentkezz be.',
  'errors.session.invalid': 'Ez a bejelentkezés nem érvényes ezen a szerveren. Jelentkezz be újra.',
  'errors.session.revoked':
    'Bejelentkeztek egy másik telefonon. Jelentkezz be újra, hogy ezen folytasd.',
  'errors.session.ended': 'A bejelentkezésed véget ért. Jelentkezz be újra.',
  'errors.session.forbidden': 'Ezzel a bejelentkezéssel ez nem engedélyezett.',
  'errors.pin.wrong': {
    one: 'Hibás PIN · még 1 próbálkozás',
    other: 'Hibás PIN · még {count} próbálkozás',
  },
  'errors.pin.locked': 'Túl sok próbálkozás · próbáld újra {time} múlva',
  'errors.pin.busy': 'Egy másik bejelentkezés ellenőrzése folyik · próbáld újra egy pillanat múlva',
  'errors.pin.invalid': 'A PIN 6–12 számjegyből áll.',
  'errors.pin.alreadySet':
    'Az imént egy másik telefonon beállítottak egy PIN-kódot. Azzal jelentkezz be.',

  'screen.title': 'Eredményjelző',
  'screen.teams': 'Csapatok',
  'screen.noTeams':
    'Még nincs csapat. Csapatot a csapat QR-kódjának beolvasásával hozhattok létre.',
  'screen.members': { one: '1 tag', other: '{count} tag' },
  'screen.agenda': 'Program',
  'screen.match': '{number}. meccs',
  'screen.break': 'Szünet',

  'phase.beforeEvent': 'Az esemény előtt',
  'phase.matchRunning': 'Meccs folyamatban',
  'phase.matchPaused': 'Szünet a meccsben',
  'phase.matchEnded': 'A meccs véget ért',
  'phase.break': 'Szünet',
  'phase.waitingForMatch': 'Hamarosan kezdünk',
  'phase.allPlayed': 'Minden meccs lement',
  'phase.finished': 'És a győztes…',
  'phase.revealed': 'Végeredmény',

  'team.word': 'Csapat',
  'team.placeholder':
    'A csapatvezérlő készül. A csapat bejelentkezése és a pontozás a következő frissítéssel érkezik.',
  'team.signedIn': 'Bejelentkezve: {team}',
  'referee.word': 'Játékvezető',
  'referee.placeholder':
    'A játékvezetői vezérlő készül. A bejelentkezés és az esemény irányítása hamarosan érkezik.',
  'referee.signedIn': 'Bejelentkezve játékvezetőként',

  'admin.title': 'Játékok és események',
  'admin.events': 'Események',
  'admin.noEvents': 'Még nincs esemény.',
  'admin.removed': 'eltávolítva',
  'admin.openScoreboard': 'Eredményjelző megnyitása',
  'admin.teamLink': 'Csapatlink',
  'admin.refereeLink': 'Játékvezetői link',
  'admin.placeholder': 'A játékok és eseménysablonok szerkesztése hamarosan érkezik.',
  'admin.kit': 'A telefonos vezérlők kipróbálása (UI-készlet)',

  'kit.title': 'UI-készlet',
  'kit.intro':
    'A csapat- és játékvezetői telefonok vezérlői, hogy kipróbálhasd őket ezen az eszközön. Itt semmi sem módosít eseményt.',
  'kit.slide': 'Csúsztatós megerősítés',
  'kit.slideRight': 'Csúsztasd a jóváhagyáshoz',
  'kit.slideLeft': 'Csúsztasd az elutasításhoz',
  'kit.slideReset': 'Csúszkák visszaállítása',
  'kit.sheet': 'Megerősítő panel',
  'kit.sheetOpen': 'Megerősítő panel megnyitása',
  'kit.sheetFail': 'A következő megerősítés hibát ad',
  'kit.sheetTitle': 'Hozzáadsz 5 percet?',
  'kit.sheetDetail': 'A hátralévő idő 22:47 lesz, a meccs 18:35 helyett 18:40-kor ér véget.',
  'kit.sheetSlide': 'Csúsztasd: +5 perc',
  'kit.sheetResult': 'Utolsó eredmény: {result}',
  'kit.confirmed': 'megerősítve',
  'kit.cancelled': 'megszakítva',
  'kit.numbers': 'Számok',
  'kit.pin': 'PIN-billentyűzet',
  'kit.pinPrompt': 'Adj meg egy PIN-kódot (legalább 6 számjegy)',
  'kit.pinEntered': '{count} számjegy megadva',
  'kit.submit': 'PIN ellenőrzése',

  'notFound.title': 'Az oldal nem található',
  'notFound.text': 'Hibás a cím, vagy az eseményt eltávolították. Olvasd be újra a QR-kódot.',
};
