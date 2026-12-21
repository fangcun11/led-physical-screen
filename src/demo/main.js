import './styles/fonts.css';
import './styles/app.css';

const params = new URLSearchParams(location.search);
if (params.has('virtual')) {
  import('./virtual.js').then(({ startVirtualDemo }) => {
    startVirtualDemo(document.getElementById('gl'));
  });
} else {
  import('./player.js');
}
