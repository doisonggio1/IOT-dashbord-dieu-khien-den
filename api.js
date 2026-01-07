const API_BASE_KEY = 'API_BASE';
function getApiBase(){
  const q = new URLSearchParams(location.search).get('api');
  if(q){ localStorage.setItem(API_BASE_KEY, q); return q; }
  return localStorage.getItem(API_BASE_KEY) || 'http://localhost:3000';
}
async function checkApiBase(apiBase){
  try{ const r = await fetch(`${apiBase}/health`); return r.ok; }catch{ return false; }
}
async function saveApiBase(apiBase){
  localStorage.setItem(API_BASE_KEY, apiBase);
  return await checkApiBase(apiBase);
}