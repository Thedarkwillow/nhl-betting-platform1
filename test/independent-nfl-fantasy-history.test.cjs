"use strict";
const test=require("node:test"),assert=require("node:assert/strict");
const {score}=require("../scripts/independent-nfl-fantasy-history.cjs");
const native={attempts:10,carries:2,targets:0,receptions:0,passing_yards:100,rushing_yards:-5,receiving_yards:0,passing_tds:1,rushing_tds:0,receiving_tds:0,passing_interceptions:1};
const extra={sack_fumbles_lost:1,rushing_fumbles_lost:0,receiving_fumbles_lost:0,fumbles_lost_total:1,passing_2pt_conversions:1,rushing_2pt_conversions:0,receiving_2pt_conversions:0,fumble_recovery_tds:0,special_teams_tds:0,def_tds:0};
const row={market:"ppOffensiveFantasyHundredths",position:"QB",participationBasis:"recorded_offensive_opportunity",components:{...native,...extra}};
test("exact signed hundredths, identity-stat agreement and explicit components",()=>{
 assert.equal(score(row,native),750);
 assert.equal(score(row,{...native,passing_yards:99}),null);
 for(const key of Object.keys(extra)){const components={...row.components};delete components[key];assert.equal(score({...row,components},native),null);}
 assert.equal(score({...row,components:{...row.components,special_teams_tds:1}},native),null);
 assert.equal(score({...row,components:{...row.components,fumbles_lost_total:2}},native),null);
 assert.equal(score({...row,position:"K"},native),null);
});
test("distance-tier kicking, misses and explicit no blocks",()=>{
 const n={fg_made:3,fg_att:4,pat_made:2,pat_att:3};
 const s={...n,fg_made_0_19:0,fg_made_20_29:0,fg_made_30_39:1,fg_made_40_49:1,fg_made_50_59:1,fg_made_60_:0,fg_missed:1,fg_blocked:0,pat_missed:1,pat_blocked:0};
 const k={market:"ppKickerFantasyHundredths",position:"K",participationBasis:"recorded_kick_attempt",components:s};
 assert.equal(score(k,n),1200);
 assert.equal(score({...k,components:{...s,fg_blocked:1}},n),null);
 assert.equal(score({...k,components:{...s,fg_made_40_49:0}},n),null);
});
