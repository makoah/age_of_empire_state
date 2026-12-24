// Alle speldata: grondstoffen, eenheden, gebouwen, onderzoek en volken.
export type Res = 'f' | 'w' | 'c' | 's';
export type Cost = Partial<Record<Res, number>>;
export const RES: Res[] = ['f', 'w', 'c', 's'];
export const RES_NAAM: Record<Res, string> = { f: 'Voedsel', w: 'Hout', c: 'Klei', s: 'Zout' };

export const TIJDPERK = ['', 'Riettijd', 'Kleitijd', 'Zouttijd'];
export const TPS = 10; // simulatiestappen per seconde bij normale snelheid

export interface UnitDef {
  naam: string; info: string; hp: number; atk: number; range: number; speed: number; cd: number;
  arm: number; parm: number; cost: Cost; time: number; age: number; at: string; sight: number;
  bonus?: Record<string, number>; splash?: number; minr?: number; cls: 'burger' | 'voet' | 'schut' | 'ruiter' | 'tuig';
}
export const UNITS: Record<string, UnitDef> = {
  dorpeling: { naam: 'Dorpeling', info: 'Verzamelt grondstoffen en bouwt.', hp: 30, atk: 3, range: 0, speed: 1.7, cd: 15, arm: 0, parm: 0, cost: { f: 50 }, time: 130, age: 1, at: 'terp', sight: 6, cls: 'burger' },
  speerman: { naam: 'Speerdrager', info: 'Goedkoop voetvolk. Sterk tegen ruiters.', hp: 50, atk: 5, range: 0.3, speed: 1.6, cd: 13, arm: 0, parm: 0, cost: { f: 45, w: 20 }, time: 140, age: 1, at: 'kamp', sight: 7, bonus: { ruiter: 2.6 }, cls: 'voet' },
  bijlman: { naam: 'Bijlvechter', info: 'Stevig voetvolk. Hakt gebouwen sneller om.', hp: 80, atk: 9, range: 0, speed: 1.55, cd: 14, arm: 2, parm: 1, cost: { f: 60, s: 25 }, time: 170, age: 2, at: 'kamp', sight: 7, bonus: { gebouw: 1.6 }, cls: 'voet' },
  slingeraar: { naam: 'Slingeraar', info: 'Lichte afstandsvechter. Sterk tegen boogschutters.', hp: 34, atk: 4, range: 4, speed: 1.65, cd: 14, arm: 0, parm: 1, cost: { f: 35, c: 25 }, time: 140, age: 1, at: 'schietbaan', sight: 8, bonus: { schut: 1.6 }, cls: 'schut' },
  boogschutter: { naam: 'Boogschutter', info: 'Groot bereik. Sterk tegen voetvolk.', hp: 40, atk: 6, range: 5.5, speed: 1.6, cd: 15, arm: 0, parm: 0, cost: { w: 40, s: 30 }, time: 170, age: 2, at: 'schietbaan', sight: 9, bonus: { voet: 1.4 }, cls: 'schut' },
  ruiter: { naam: 'Ruiter', info: 'Snel. Sterk tegen schutters en dorpelingen.', hp: 105, atk: 9, range: 0.2, speed: 2.9, cd: 14, arm: 1, parm: 1, cost: { f: 80, s: 35 }, time: 200, age: 2, at: 'stal', sight: 9, bonus: { schut: 1.5, burger: 1.5 }, cls: 'ruiter' },
  ram: { naam: 'Stormram', info: 'Beukt gebouwen kapot. Pijlen doen weinig.', hp: 230, atk: 6, range: 0.2, speed: 1, cd: 25, arm: 0, parm: 8, cost: { w: 160, s: 60 }, time: 300, age: 3, at: 'werkplaats', sight: 6, bonus: { gebouw: 11 }, cls: 'tuig' },
  steenwerper: { naam: 'Steenwerper', info: 'Raakt een heel gebied van ver. Kwetsbaar van dichtbij.', hp: 80, atk: 28, range: 9, speed: 0.9, cd: 45, arm: 0, parm: 4, cost: { w: 160, c: 80, s: 80 }, time: 350, age: 3, at: 'werkplaats', sight: 10, bonus: { gebouw: 2.2 }, splash: 1.3, minr: 2.5, cls: 'tuig' },
};

export interface BuildDef {
  naam: string; info: string; size: number; hp: number; cost: Cost; time: number; age: number;
  pop?: number; drop?: boolean; atk?: number; range?: number; sight: number; walk?: boolean; water?: boolean; arm: number;
}
export const BUILDS: Record<string, BuildDef> = {
  terp: { naam: 'Terp', info: 'Hart van je nederzetting. Leidt dorpelingen op, slaat alles op.', size: 3, hp: 1500, cost: { w: 300, c: 250 }, time: 900, age: 2, pop: 10, drop: true, atk: 7, range: 6, sight: 10, arm: 3 },
  hoeve: { naam: 'Hoeve', info: 'Plaats voor 8 inwoners extra.', size: 2, hp: 350, cost: { w: 40 }, time: 160, age: 1, pop: 8, sight: 5, arm: 1 },
  schuur: { naam: 'Schuur', info: 'Opslag dicht bij het werk. Hier verbeter je gereedschap.', size: 2, hp: 400, cost: { w: 80 }, time: 200, age: 1, drop: true, sight: 6, arm: 1 },
  akker: { naam: 'Akker', info: 'Onuitputtelijk voedsel voor één dorpeling.', size: 2, hp: 150, cost: { w: 50 }, time: 110, age: 1, sight: 3, walk: true, arm: 0 },
  fuik: { naam: 'Fuik', info: 'Bouw op een zandplaat. Vangt vanzelf vis bij vloed.', size: 1, hp: 120, cost: { w: 60 }, time: 120, age: 1, sight: 4, water: true, arm: 0 },
  kamp: { naam: 'Krijgskamp', info: 'Leidt voetvolk op.', size: 3, hp: 800, cost: { w: 150 }, time: 320, age: 1, sight: 7, arm: 2 },
  schietbaan: { naam: 'Schietbaan', info: 'Leidt slingeraars en boogschutters op.', size: 3, hp: 700, cost: { w: 150 }, time: 320, age: 1, sight: 7, arm: 2 },
  palissade: { naam: 'Palissade', info: 'Houdt de vijand buiten. Sleep om een rij te bouwen.', size: 1, hp: 260, cost: { w: 6 }, time: 45, age: 1, sight: 2, arm: 3 },
  poort: { naam: 'Poort', info: 'Alleen jij en je bondgenoten kunnen erdoor.', size: 1, hp: 380, cost: { w: 25 }, time: 90, age: 1, sight: 3, arm: 3 },
  stal: { naam: 'Stal', info: 'Leidt ruiters op.', size: 3, hp: 800, cost: { w: 170, c: 40 }, time: 340, age: 2, sight: 7, arm: 2 },
  smidse: { naam: 'Smidse', info: 'Verbetert wapens en bepantsering.', size: 2, hp: 600, cost: { w: 130, c: 60 }, time: 300, age: 2, sight: 6, arm: 2 },
  toren: { naam: 'Wachttoren', info: 'Schiet op vijanden in de buurt.', size: 1, hp: 600, cost: { w: 40, c: 110 }, time: 300, age: 2, atk: 7, range: 7, sight: 10, arm: 4 },
  werkplaats: { naam: 'Werkplaats', info: 'Bouwt belegeringstuig.', size: 3, hp: 800, cost: { w: 200, c: 100 }, time: 380, age: 3, sight: 7, arm: 2 },
  baken: { naam: 'Zeebaken', info: 'Houd het vijf minuten brandend en je wint.', size: 3, hp: 2200, cost: { f: 700, w: 900, c: 900, s: 700 }, time: 2400, age: 3, sight: 12, arm: 4 },
};
export const BUILD_ORDER = ['hoeve', 'schuur', 'akker', 'fuik', 'kamp', 'schietbaan', 'palissade', 'poort', 'stal', 'smidse', 'toren', 'terp', 'werkplaats', 'baken'];
export const BAKEN_TICKS = 5 * 60 * TPS;

export interface TechDef { naam: string; info: string; at: string; cost: Cost; time: number; age: number; req?: string }
export const TECHS: Record<string, TechDef> = {
  tijd2: { naam: 'Naar de Kleitijd', info: 'Ruiters, bogen, torens en de smidse.', at: 'terp', cost: { f: 450 }, time: 600, age: 1 },
  tijd3: { naam: 'Naar de Zouttijd', info: 'Belegeringstuig en het Zeebaken.', at: 'terp', cost: { f: 800, s: 300 }, time: 800, age: 2, req: 'tijd2' },
  sikkel: { naam: 'Getande sikkel', info: 'Voedsel verzamelen gaat 20% sneller.', at: 'schuur', cost: { f: 80, w: 80 }, time: 250, age: 1 },
  dissel: { naam: 'Geslepen dissel', info: 'Hout hakken gaat 20% sneller.', at: 'schuur', cost: { f: 100, w: 50 }, time: 250, age: 1 },
  juk: { naam: 'Draagjuk', info: 'Dorpelingen dragen 6 meer.', at: 'schuur', cost: { f: 120, w: 100 }, time: 300, age: 2 },
  spade: { naam: 'Beslagen spade', info: 'Klei en zout winnen gaat 25% sneller.', at: 'schuur', cost: { f: 120, w: 120 }, time: 300, age: 2 },
  wapen1: { naam: 'Harde klingen', info: 'Alle soldaten +1 aanval.', at: 'smidse', cost: { f: 120, s: 60 }, time: 300, age: 2 },
  wapen2: { naam: 'Gezouten staal', info: 'Alle soldaten nog +2 aanval.', at: 'smidse', cost: { f: 220, s: 180 }, time: 450, age: 3, req: 'wapen1' },
  pantser1: { naam: 'Lederen wambuis', info: 'Alle soldaten +1 bescherming.', at: 'smidse', cost: { f: 120, s: 60 }, time: 300, age: 2 },
  pantser2: { naam: 'Schubbenhemd', info: 'Alle soldaten nog +1 bescherming en +10% leven.', at: 'smidse', cost: { f: 220, s: 180 }, time: 450, age: 3, req: 'pantser1' },
};

export const RESKIND: Record<string, { naam: string; r: Res; amt: number }> = {
  boom: { naam: 'Els', r: 'w', amt: 90 },
  braam: { naam: 'Bramen', r: 'f', amt: 170 },
  klei: { naam: 'Kleiput', r: 'c', amt: 350 },
  zout: { naam: 'Zoutpan', r: 's', amt: 350 },
};

export interface VolkDef {
  naam: string; info: string; gather?: Partial<Record<Res, number>>; range?: number; tij?: boolean; fuik?: number;
  goedkoop?: Record<string, number>; burgerSnel?: number; hp?: number;
}
export const VOLKEN: Record<string, VolkDef> = {
  veen: { naam: 'Veenlieden', info: 'Hakken hout 15% sneller. Gebouwen hebben 15% meer leven.', gather: { w: 1.15 }, hp: 1.15 },
  duin: { naam: 'Duinvolk', info: 'Schutters schieten 1 vak verder. Winnen zout 10% sneller.', gather: { s: 1.1 }, range: 1 },
  rivier: { naam: 'Rivierlui', info: 'Waden bij vloed zonder vertraging. Fuiken vangen 50% meer.', tij: true, fuik: 1.5 },
  heide: { naam: 'Heidestam', info: 'Ruiters 20% goedkoper. Dorpelingen lopen 10% sneller.', goedkoop: { ruiter: 0.8 }, burgerSnel: 1.1 },
};
export const KLEUREN = [0x2f6fd0, 0xd23b2e, 0xe9b824, 0x7b3fa8, 0xef7d1a, 0x18a0a0, 0xd65a9a, 0xe8e4d8];
export const KLEURNAAM = ['Blauw', 'Rood', 'Geel', 'Paars', 'Oranje', 'Turkoois', 'Roze', 'Wit'];
export const NIVEAU = ['', 'Rustig', 'Normaal', 'Pittig'];
export const hex = (c: number) => '#' + c.toString(16).padStart(6, '0');
