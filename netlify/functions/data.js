// Netlify Function: proxy ke Google Apps Script (GAS) read-only API.
// Env yang wajib di-set di Netlify:
//   GAS_URL            = URL deployment /exec Apps Script
//   API_KEY            = sama dengan Script Property API_KEY di Apps Script
//   DASHBOARD_PASSWORD = password untuk login dashboard
//
// Request dari browser:
//   GET /.netlify/functions/data?period=all|day|week|month
//   Header: x-dashboard-password: <password>
//
// Response:
//   200 { ok:true, data:{...} }
//   401 { ok:false, error:"unauthorized" }
//   502 { ok:false, error:"<pesan jelas>" }

'use strict';

const ALLOWED_PERIODS = ['all', 'day', 'week', 'month'];

function jsonResponse(statusCode, body) {
  return {
    statusCode,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store'
    },
    body: JSON.stringify(body)
  };
}

exports.handler = async function (event) {
  try {
    const GAS_URL = process.env.GAS_URL;
    const API_KEY = process.env.API_KEY;
    const DASHBOARD_PASSWORD = process.env.DASHBOARD_PASSWORD;

    // Env wajib
    if (!GAS_URL || !API_KEY || !DASHBOARD_PASSWORD) {
      return jsonResponse(500, {
        ok: false,
        error: 'server_misconfigured',
        message: 'Env GAS_URL / API_KEY / DASHBOARD_PASSWORD belum di-set di Netlify.'
      });
    }

    // Verifikasi password dari header
    const headers = event.headers || {};
    const provided =
      headers['x-dashboard-password'] ||
      headers['X-Dashboard-Password'] ||
      '';

    if (!provided || provided !== DASHBOARD_PASSWORD) {
      return jsonResponse(401, { ok: false, error: 'unauthorized' });
    }

    // Period
    const qs = event.queryStringParameters || {};
    let period = qs.period || 'all';
    if (ALLOWED_PERIODS.indexOf(period) === -1) period = 'all';

    // Panggil GAS
    const url = GAS_URL + '?key=' + encodeURIComponent(API_KEY) +
                '&period=' + encodeURIComponent(period);

    let gasRes;
    try {
      // fetch di Node 18+ (Netlify Functions) otomatis follow redirect.
      gasRes = await fetch(url, {
        method: 'GET',
        redirect: 'follow',
        headers: { 'Accept': 'application/json' }
      });
    } catch (e) {
      return jsonResponse(502, {
        ok: false,
        error: 'gas_unreachable',
        message: 'Gagal menghubungi Apps Script: ' + (e && e.message ? e.message : String(e))
      });
    }

    const text = await gasRes.text();

    // GAS mengembalikan 200 dengan JSON. Kalau bukan 200, laporkan.
    if (!gasRes.ok) {
      return jsonResponse(502, {
        ok: false,
        error: 'gas_http_error',
        message: 'Apps Script membalas HTTP ' + gasRes.status + '. Pastikan deployment Web App = Anyone dan URL /exec benar.',
        detail: text.slice(0, 300)
      });
    }

    // Parse JSON
    let parsed;
    try {
      parsed = JSON.parse(text);
    } catch (e) {
      return jsonResponse(502, {
        ok: false,
        error: 'gas_not_json',
        message: 'Apps Script tidak mengembalikan JSON. Cek deployment (Execute as Me, Who has access Anyone) dan pastikan doGet(e) mengembalikan ContentService JSON.',
        detail: text.slice(0, 300)
      });
    }

    // GAS membalas { ok:false, error:... }
    if (!parsed || parsed.ok !== true) {
      return jsonResponse(502, {
        ok: false,
        error: 'gas_error',
        message: 'Apps Script membalas ok:false: ' + (parsed && parsed.error ? parsed.error : 'unknown')
      });
    }

    // Teruskan field data saja
    return jsonResponse(200, { ok: true, data: parsed.data });

  } catch (err) {
    return jsonResponse(500, {
      ok: false,
      error: 'internal_error',
      message: 'Terjadi kesalahan di function: ' + (err && err.message ? err.message : String(err))
    });
  }
};