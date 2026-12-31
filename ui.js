
document.querySelectorAll('.accordion-button').forEach(b=>b.onclick=()=>{
 const panel=b.closest('.accordion-item')?.querySelector('.accordion-collapse');
 if(panel) {
 const open=panel.classList.toggle('show');
 b.classList.toggle('collapsed',!open);
 b.setAttribute('aria-expanded',open);
 }
});
document.querySelectorAll('[data-bs-toggle="offcanvas"],[data-bs-dismiss="offcanvas"]').forEach(b=>b.onclick=()=>document.querySelector('header .offcanvas')?.classList.toggle('show'));
document.querySelectorAll('.o_search_btn').forEach(button => {
  button.onclick = event => {
    event.preventDefault()
    button.nextElementSibling.classList.toggle('d-none')
    button.nextElementSibling.querySelector('input').focus()
  }
})
document.querySelectorAll('header .offcanvas a').forEach(link => {
  link.onclick = () => link.closest('.offcanvas').classList.remove('show')
})
const picker = document.querySelector('#file')
if (picker) {
  const browse = document.querySelector('#browse')
  const zone = browse.parentElement
  const expected = document.querySelector('[aria-label="Document Hash"]')
  const result = document.createElement('output')
  result.id = 'result'
  result.className = 'd-block mt-3'
  expected.parentElement.after(result)
  let digest, sequence = 0
  function compareHash() {
    const hash = expected.value.trim().toLowerCase().replace(/^0x/, '')
    if (!digest) {
      result.textContent = 'Choose a document first.'
      return
    }
    const verdict = !hash ? 'SHA-256' : !/^[a-f0-9]{64}$/.test(hash)
      ? 'Enter 64 hexadecimal digits' : hash === digest ? 'Hashes match' : 'Hashes differ'
    result.textContent = verdict + ' — ' + digest
  }
  async function fingerprint(file) {
    if (!file) return
    const id = ++sequence
    digest = ''
    zone.querySelector('p').textContent = file.name
    if (!/\.(pdf|docx|png)$/i.test(file.name) || file.size > 25000000) {
      result.textContent = 'Choose a PDF, DOCX or PNG up to 25 MB.'
      return
    }
    result.textContent = 'Computing fingerprint…'
    try {
      const bytes = await crypto.subtle.digest('SHA-256', await file.arrayBuffer())
      if (id !== sequence) return
      digest = Array.from(new Uint8Array(bytes), n => n.toString(16).padStart(2,'0')).join('')
      compareHash()
    } catch {
      if (id === sequence) result.textContent = 'Cannot read file. Try HTTPS or localhost.'
    }
  }
  browse.onclick = () => picker.click()
  picker.onchange = () => fingerprint(picker.files[0])
  zone.ondragover = event => event.preventDefault()
  zone.ondrop = event => {
    event.preventDefault()
    fingerprint(event.dataTransfer.files[0])
  }
  expected.oninput = () => { if (digest) compareHash() }
  document.querySelector('#verify').onclick = compareHash
}
