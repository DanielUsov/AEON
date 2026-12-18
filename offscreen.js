const clipboardBuffer = document.querySelector( 'textarea' );
if ( !clipboardBuffer ) throw new Error( 'Clipboard textarea is missing.' );

chrome.runtime.onMessage.addListener( ( message, _sender, sendResponse ) => {
  if (
    typeof message !== 'object' ||
    message === null ||
    !( 'type' in message ) ||
    message.type !== 'copy-tab-urls' ||
    !( 'text' in message ) ||
    typeof message.text !== 'string'
  ) return;

  clipboardBuffer.value = message.text;
  try {
    clipboardBuffer.select();
    // Offscreen documents lack focus, which navigator.clipboard requires.
    sendResponse( document.execCommand( 'copy' ) );
  } finally {
    clipboardBuffer.value = '';
  }
} );
