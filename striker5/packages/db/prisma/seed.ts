import { PrismaClient } from '@prisma/client';
const prisma = new PrismaClient();
const countries = [
  { code: 'NVA', name: 'Novara', confederation: 'AFC' },
  { code: 'CAL', name: 'Calidia', confederation: 'UEFA' },
  { code: 'VST', name: 'Vespera', confederation: 'CONMEBOL' },
];
const leagueDefs = [
  { id: 'nva-premier', name: 'Novara Premier', countryCode: 'NVA', tier: 1 },
  { id: 'nva-championship', name: 'Novara Championship', countryCode: 'NVA', tier: 2 },
  { id: 'cal-division-one', name: 'Calidia Division One', countryCode: 'CAL', tier: 1 },
  { id: 'cal-division-two', name: 'Calidia Division Two', countryCode: 'CAL', tier: 2 },
  { id: 'vst-superliga', name: 'Vespera Superliga', countryCode: 'VST', tier: 1 },
];
const names = ['Harbour FC','Metro Athletic','Royal Comets','Ironbridge','Northstar United','Cedar Town','Riverside 05','Summit Rovers','Bluehaven','Eastgate City','Redmont','Silverlake','Kingsport','Westvale','Orchard FC','Stonefield','Aurora Sporting','Valley Wanderers','Port Union','Crown Athletic'];
const firstNames = ['Ari','Mateo','Noah','Elias','Ravi','Dario','Luca','Milan','Sami','Theo','Ishan','Nico','Amir','Jonas','Kai','Leo','Tariq','Enzo','Omar','Felix','Dev','Rohan','Mika','Anton'];
const lastNames = ['Vale','Santos','Reed','Kovac','Shah','Costa','Marin','Bennett','Nouri','Silva','Rao','Meyer','Petrov','Ibrahim','Chen','Moretti','Singh','Novak','Diaz','Fischer'];
function attrs(seed: number) { const v = (n: number) => 48 + ((seed * (n + 11) * 17) % 49); return { pace:v(1), shooting:v(2), passing:v(3), dribbling:v(4), defending:v(5), physicality:v(6), stamina:v(7) }; }
async function main() {
  for (const c of countries) await prisma.country.upsert({ where:{code:c.code}, update:c, create:c });
  for (const l of leagueDefs) await prisma.league.upsert({ where:{id:l.id}, update:l, create:l });
  for (let li = 0; li < leagueDefs.length; li++) {
    const league = leagueDefs[li]!;
    for (let ci = 0; ci < 20; ci++) {
      const clubId = `${league.id}-club-${String(ci + 1).padStart(2,'0')}`;
      const clubName = `${names[ci]}${li > 0 ? ` ${['','B','II','Reserves','Academy'][li] ?? ''}` : ''}`.trim();
      await prisma.club.upsert({ where:{id:clubId}, update:{name:clubName}, create:{ id:clubId, name:clubName, shortName:clubName.slice(0,3).toUpperCase(), countryCode:league.countryCode, leagueId:league.id, primaryColor:['#16C784','#4D8DFF','#FF6B4A','#E2B84B'][ci%4]!, secondaryColor:'#101820' } });
      for (let pi = 0; pi < 23; pi++) {
        const seed = li * 10000 + ci * 100 + pi + 1;
        const position = (pi === 0 ? 'GK' : pi < 8 ? 'DEF' : pi < 16 ? 'MID' : 'FWD') as 'GK' | 'DEF' | 'MID' | 'FWD';
        const a = attrs(seed);
        const overall = Math.round(Object.values(a).reduce((s,n)=>s+n,0)/7);
        const playerId = `p-${league.id}-${ci+1}-${pi+1}`;
        const player = await prisma.player.upsert({ where:{id:playerId}, update:{}, create:{ id:playerId, name:`${firstNames[seed%firstNames.length]} ${lastNames[(seed*3)%lastNames.length]}`, countryCode:league.countryCode, age:18+(seed%16), heightCm:168+(seed%29), preferredFoot:seed%3===0?'LEFT':'RIGHT', weakFoot:1+(seed%5), skillMoves:1+(seed%5), position, secondaryPositions:[], ...a, overall, potential:Math.min(99,overall+8) } });
        await prisma.clubPlayer.upsert({ where:{id:`roster-${clubId}-${player.id}`}, update:{}, create:{ id:`roster-${clubId}-${player.id}`, clubId, playerId:player.id, shirtNumber:pi+1 } });
      }
    }
  }
  for (const c of countries) await prisma.nationalTeam.upsert({ where:{id:`nt-${c.code}`}, update:{}, create:{id:`nt-${c.code}`, countryCode:c.code, name:`${c.name} National Team`} });
  console.log('Seed complete: 3 countries, 5 leagues, 100 clubs and 2,300 fictional players.');
}
main().catch((e)=>{ console.error(e); process.exit(1); }).finally(()=>prisma.$disconnect());
