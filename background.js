const clipboardPage = 'offscreen.html';
let copyQueue = Promise.resolve();

chrome.action.onClicked.addListener( ( { windowId } ) => {
  copyQueue = copyQueue
    .then( () => copyAndNotify( windowId ) )
    .catch( ( error ) => console.error( 'AEON could not show the copy result.', error ) );
  return copyQueue;
} );

/** @param {number} windowId */
async function copyAndNotify( windowId ) {
  let message;
  try {
    const copiedCount = await copyWindowUrls( windowId );
    if ( copiedCount === 0 ) {
      message = 'No tab URLs to copy in this window.';
    } else {
      const label = copiedCount === 1 ? 'URL' : 'URLs';
      message = `Copied ${ copiedCount } tab ${ label } to the clipboard.`;
    }
  } catch ( error ) {
    console.error( 'AEON could not copy tab URLs.', error );
    message = 'Could not copy tab URLs. Try again.';
  }

  await chrome.notifications.create( 'aeon-copy-result', {
    type: 'basic',
    title: 'AEON',
    iconUrl: 'icons/icon128.png',
    message,
  } );
}

/** @param {number} windowId */
async function copyWindowUrls( windowId ) {
  const tabs = await chrome.tabs.query( { windowId } );
  const urls = tabs
    .sort( ( first, second ) => first.index - second.index )
    .map( ( tab ) => tab.url )
    .filter( Boolean );
  if ( urls.length === 0 ) return 0;

  const contexts = await chrome.runtime.getContexts( {
    contextTypes: [ 'OFFSCREEN_DOCUMENT' ],
    documentUrls: [ chrome.runtime.getURL( clipboardPage ) ],
  } );
  if ( contexts.length === 0 ) {
    await chrome.offscreen.createDocument( {
      url: clipboardPage,
      reasons: [ 'CLIPBOARD' ],
      justification: 'Copy the current window’s tab URLs when the toolbar button is clicked.',
    } );
  }

  const copied = await chrome.runtime.sendMessage( { type: 'copy-tab-urls', text: urls.join( '\n' ) } );
  if ( copied !== true ) {
    throw new Error( 'Chrome could not write to the clipboard.' );
  }
  return urls.length;
}
