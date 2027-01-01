/** @type {HTMLButtonElement | null} */
const copyButton = /** @type {HTMLButtonElement | null} */ ( document.querySelector( '#copy' ) );
/** @type {HTMLButtonElement | null} */
const pasteButton = /** @type {HTMLButtonElement | null} */ ( document.querySelector( '#paste' ) );
if ( !copyButton || !pasteButton ) throw new Error( 'Popup buttons are missing.' );

copyButton.addEventListener( 'click', runCopy );
pasteButton.addEventListener( 'click', runPaste );

/** @returns {Promise<number>} */
async function getWindowId() {
  const [ activeTab ] = await chrome.tabs.query( { active: true, currentWindow: true } );
  if ( !activeTab ) throw new Error( 'No active tab in the current window.' );
  return activeTab.windowId;
}

async function runCopy() {
  try {
    const windowId = await getWindowId();
    await chrome.runtime.sendMessage( { type: 'copy-window-urls', windowId } );
  } catch ( error ) {
    console.error( 'AEON could not start copying tab URLs.', error );
    await chrome.runtime.sendMessage( { type: 'copy-window-error' } ).catch( () => {} );
  } finally {
    window.close();
  }
}

async function runPaste() {
  // Start reading while the click still counts as a user gesture.
  const clipboardText = navigator.clipboard.readText();
  try {
    const windowId = await getWindowId();
    /** @type {string} */
    let text;
    try {
      text = await clipboardText;
    } catch ( error ) {
      console.error( 'AEON could not read the clipboard.', error );
      await chrome.runtime.sendMessage( { type: 'paste-clipboard-error' } );
      return;
    }
    await chrome.runtime.sendMessage( { type: 'paste-tab-urls', windowId, text } );
  } catch ( error ) {
    clipboardText.catch( () => {} );
    console.error( 'AEON could not start pasting tab URLs.', error );
    await chrome.runtime.sendMessage( { type: 'paste-window-error' } ).catch( () => {} );
  } finally {
    window.close();
  }
}
