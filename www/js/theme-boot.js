// Klassiek (blokkerend) script: zet het kleurenschema vóór de eerste weergave.
document.documentElement.dataset.theme = localStorage.getItem('shieldplayer.theme') || 'dark';
