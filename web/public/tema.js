// Prima del disegno della pagina, per evitare il lampo del tema sbagliato.
document.documentElement.dataset.tema = localStorage.getItem('tema') ?? 'automatico'
