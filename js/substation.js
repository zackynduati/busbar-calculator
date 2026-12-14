/*!
 * Substation clearance module — 11 kV and 33 kV
 * --------------------------------------------------------------------------
 * Checks the distances in a substation design against
 *   1. the air clearance that the rated lightning impulse withstand voltage needs,
 *      corrected for altitude (IEC 60071-1 and IEC 60071-2), and
 *   2. the Kenya Power (KPLC) minimum distances for primary distribution
 *      substations.
 * Adds BusbarCalc.substation() and the substation input defaults to
 * BusbarCalc.DEFAULT_INPUTS.
 *
 * WHERE EVERY NUMBER COMES FROM
 *   IEC_A1      IS/IEC 60071-1:2006 with Amendment 1, Annex A, Table A.1 (minimum air
 *               clearance, rod-structure configuration, for each standard rated lightning
 *               impulse withstand voltage). IEC 61936-1 Annex A takes its clearances
 *               from this table. Read from the published text of the standard.
 *   LEVELS      IEC 60071-1 Table 2: Um 12 kV has Ud 28 kV and Up 60, 75 or 95 kV;
 *               Um 36 kV has Ud 70 kV and Up 145 or 170 kV.
 *   Ka          IEC 60071-1 clause 5.4: the altitude correction factor Ka applies at any
 *               altitude. Ka = exp(m·H/8150), with m = 1.0 for lightning impulse
 *               (IEC 60071-2, as quoted in manufacturer documentation).
 *   KPLC        KPLC tender "Primary Distribution Substations and Associated Lines"
 *               (Volume II, Section V, January 2026), section 3.1.1 "Design Data, High and
 *               Medium Voltage", items 10 and 11 (project specific data), and the creepage
 *               and altitude lines that follow. Values are as printed in that document.
 *
 * NOT INCLUDED (no verified source found): the IEC 61936-1 values for protective barrier
 * and obstacle clearances, gangway and escape widths, minimum heights and transformer
 * spacing. Enter them as "Other requirements" in the interface.
 *
 * Units: mm, kV, m.
 */
(function (root, factory) {
  var BC = (typeof module === 'object' && module.exports) ? require('./busbar-engine.js') : root.BusbarCalc;
  factory(BC);
})(typeof self !== 'undefined' ? self : this, function (BC) {
  'use strict';

  var SUB_DEFAULTS = {
    subLevel: '11', subUp: '95', subKplc: 'on', subCoast: 'inland',
    subDpe: 0, subDpp: 0, subDbus: 0, subDh: 0, subDcreep: 0,
    subX1Name: '', subX1Req: 0, subX1Des: 0,
    subX2Name: '', subX2Req: 0, subX2Des: 0,
    subX3Name: '', subX3Req: 0, subX3Des: 0
  };
  Object.assign(BC.DEFAULT_INPUTS, SUB_DEFAULTS);

  // IEC 60071-1 Annex A, Table A.1 (as replaced by Amendment 1): [Up kV, minimum clearance mm], rod-structure
  var IEC_A1 = [[20, 60], [40, 60], [60, 90], [75, 120], [95, 160], [125, 220], [145, 270], [170, 320], [200, 380], [250, 480],
                [325, 630], [380, 750], [450, 900], [550, 1100], [650, 1300], [750, 1500]];

  // System levels. kplc = the project specific data of the KPLC primary substation specification
  var LEVELS = {
    '11': { label: '11 kV (Um 12 kV)', Um: 12, Ud: 28, Ups: [60, 75, 95],
            kplc: { Up: 95, Ud: 28, pe: 500, pp: 450, busPP: 2500, h: 2900 } },
    '33': { label: '33 kV (Um 36 kV)', Um: 36, Ud: 70, Ups: [145, 170],
            kplc: { Up: 170, Ud: 70, pe: 500, pp: 450, busPP: 2800, h: 2900 } }
  };
  var KPLC_ALT = 2200;                              // m: all HV and MV equipment is specified for 2200 m
  var KPLC_CREEP = { inland: 25, coast: 31 };       // mm/kV: inland, and coast and industrial areas

  function altFactor(H) { return Math.exp(Math.max(0, H) / 8150); }   // lightning impulse, m = 1.0

  // the smallest standard level at or above the requirement, and its clearance
  function clearanceFor(UpReq) {
    for (var k = 0; k < IEC_A1.length; k++) if (IEC_A1[k][0] >= UpReq - 1e-9) return { Up: IEC_A1[k][0], N: IEC_A1[k][1] };
    return null;
  }

  function substation(rawInp) {
    var i = Object.assign({}, BC.DEFAULT_INPUTS, rawInp || {});
    var errors = [], warnings = [], notes = [];
    var lv = LEVELS[String(i.subLevel)];
    if (!lv) return { errors: ['Choose 11 kV or 33 kV.'], warnings: warnings, notes: notes };
    var H = Number(i.altitude);
    if (!(H >= 0 && H <= 5000)) errors.push('Site altitude must be between 0 and 5000 m.');
    var Up = Number(i.subUp);
    if (lv.Ups.indexOf(Up) < 0) Up = lv.kplc.Up;
    if (errors.length) return { errors: errors, warnings: warnings, notes: notes };

    var Ka = altFactor(H), UpReq = Up * Ka, sel = clearanceFor(UpReq);
    var sea = clearanceFor(Up);
    var Ka2200 = altFactor(KPLC_ALT), sel2200 = clearanceFor(Up * Ka2200);
    var useK = String(i.subKplc) === 'on', K = useK ? lv.kplc : null;
    if (!sel) return { errors: ['The corrected impulse withstand voltage (' + UpReq.toFixed(0) + ' kV) is above the range of Table A.1 used here.'], warnings: warnings, notes: notes };

    var num = function (k) { var v = Number(i[k]); return v > 0 ? v : 0; };
    var checks = [];
    var add = function (id, label, iec, kplc, design, srcIec, srcKplc) {
      var req = Math.max(iec || 0, kplc || 0);
      var gov = (kplc || 0) > (iec || 0) ? srcKplc : (iec ? srcIec : srcKplc);
      var c = { id: id, label: label, iec: iec || null, kplc: kplc || null, req: req, source: gov, design: design };
      c.status = design > 0 ? (design >= req - 1e-9 ? 'ok' : 'fail') : 'open';
      c.margin = design > 0 ? design - req : null;
      checks.push(c);
    };
    var SI = 'IEC 60071-1 Table A.1 with altitude factor', SK = 'KPLC specification, 3.1.1 item 11';
    add('pe', 'Phase to earth', sel.N, K && K.pe, num('subDpe'), SI, SK + 'a');
    add('pp', 'Phase to phase', sel.N, K && K.pp, num('subDpp'), SI, SK + 'b');
    if (K) add('bus', 'Busbars, phase to phase (switchyard)', null, K.busPP, num('subDbus'), '', SK + 'c');
    if (K) add('h', 'Height of live parts above ground', null, K.h, num('subDh'), '', SK + 'd');
    if (K) {
      var spec = KPLC_CREEP[String(i.subCoast)] || KPLC_CREEP.inland;
      add('creep', 'Insulator creepage distance', null, spec * lv.Um, num('subDcreep'), '', 'KPLC specification, 3.1.1 item 15 (' + spec + ' mm/kV × Um ' + lv.Um + ' kV)');
    }
    [1, 2, 3].forEach(function (n) {
      var name = String(i['subX' + n + 'Name'] || '').trim(), req = num('subX' + n + 'Req');
      if (name && req > 0) {
        var c = { id: 'x' + n, label: name, iec: null, kplc: null, req: req, source: 'Your requirement', design: num('subX' + n + 'Des'), custom: true };
        c.status = c.design > 0 ? (c.design >= req - 1e-9 ? 'ok' : 'fail') : 'open';
        c.margin = c.design > 0 ? c.design - req : null;
        checks.push(c);
      }
    });

    if (K && Up < K.Up) warnings.push('KPLC specifies a lightning impulse withstand voltage of ' + K.Up + ' kV at ' + lv.Um + ' kV. The ' + Up + ' kV selected is lower.');
    if (K && K.pp < K.pe) warnings.push('The KPLC table prints a phase-to-phase distance (' + K.pp + ' mm) lower than the phase-to-earth distance (' + K.pe + ' mm). Check this with KPLC. Phase to phase is normally not smaller than phase to earth.');
    if (H > 1000) notes.push('Above 1000 m the air is thinner and the withstand voltage falls, so the clearance is chosen for ' + Up + ' kV × ' + Ka.toFixed(3) + ' = ' + UpReq.toFixed(0) + ' kV.');
    if (K && H < KPLC_ALT) notes.push('KPLC specifies equipment for ' + KPLC_ALT + ' m. At that altitude the IEC clearance would be ' + sel2200.N + ' mm (factor ' + Ka2200.toFixed(3) + ').');
    if (K) notes.push('KPLC also requires a reinforced concrete firewall between the equipment and the control building or the transformers wherever the allowed clearance is not met, and an oil collection pit and oil interceptor under each transformer.');

    var fails = checks.filter(function (c) { return c.status === 'fail'; }).length;
    var open = checks.filter(function (c) { return c.status === 'open'; }).length;
    return {
      errors: errors, warnings: warnings, notes: notes, level: lv, Up: Up, Ka: Ka, UpReq: UpReq, UpSel: sel.Up, N: sel.N, Nsea: sea.N,
      N2200: sel2200.N, kplc: K, checks: checks, fails: fails, open: open,
      status: fails ? 'fail' : open === checks.length ? 'open' : open ? 'partial' : 'ok'
    };
  }

  BC.substation = substation;
  BC.SUB_LEVELS = LEVELS;
  BC.IEC_A1 = IEC_A1;
  BC.subAltFactor = altFactor;
  return BC;
});
