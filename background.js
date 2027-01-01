const clipboardPage = 'offscreen.html';
const openableProtocols = new Set( [ 'http:', 'https:', 'file:', 'chrome-extension:' ] );
let actionQueue = Promise.resolve();

chrome.runtime.onMessage.addListener( ( message, _sender, sendResponse ) => {
  if ( !isPopupRequest( message ) ) return;
  sendResponse( { accepted: true } );
  actionQueue = actionQueue
    .then( () => handlePopupRequest( message ) )
    .catch( ( error ) => console.error( 'AEON could not finish the requested action.', error ) );
} );

/**
 * @param {unknown} message
 * @returns {message is PopupRequest}
 */
function isPopupRequest( message ) {
  if ( typeof message !== 'object' || message === null || !( 'type' in message ) ) return false;
  if ( message.type === 'copy-window-urls' ) {
    return 'windowId' in message && typeof message.windowId === 'number';
  }
  if ( message.type === 'paste-tab-urls' ) {
    return 'windowId' in message &&
      typeof message.windowId === 'number' &&
      'text' in message &&
      typeof message.text === 'string';
  }
  return message.type === 'paste-clipboard-error' ||
    message.type === 'copy-window-error' ||
    message.type === 'paste-window-error';
}

/** @param {PopupRequest} request */
async function handlePopupRequest( request ) {
  switch ( request.type ) {
    case 'copy-window-urls':
      return copyAndNotify( request.windowId );
    case 'paste-tab-urls':
      return pasteAndNotify( request.windowId, request.text );
    case 'paste-clipboard-error':
      return showNotification( 'aeon-paste-result', 'Could not read the clipboard. Try again.' );
    case 'copy-window-error':
      return showNotification( 'aeon-copy-result', 'Could not copy tab URLs. Try again.' );
    case 'paste-window-error':
      return showNotification( 'aeon-paste-result', 'Could not open tab URLs. Try again.' );
  }
}

/**
 * @param {string} id
 * @param {string} message
 */
async function showNotification( id, message ) {
  await chrome.notifications.create( id, {
    type: 'basic',
    title: 'AEON',
    iconUrl: 'icons/icon128.png',
    message,
  } );
}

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

  await showNotification( 'aeon-copy-result', message );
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

/**
 * @param {number} windowId
 * @param {string} text
 */
async function pasteAndNotify( windowId, text ) {
  let message;
  try {
    const openedCount = await pasteWindowUrls( windowId, text );
    if ( openedCount === 0 ) {
      message = 'No URLs found in the clipboard.';
    } else {
      const label = openedCount === 1 ? 'URL' : 'URLs';
      message = `Opened ${ openedCount } tab ${ label } from the clipboard.`;
    }
  } catch ( error ) {
    console.error( 'AEON could not open tab URLs.', error );
    message = 'Could not open tab URLs. Try again.';
  }

  await showNotification( 'aeon-paste-result', message );
}

/**
 * @param {number} windowId
 * @param {string} text
 */
async function pasteWindowUrls( windowId, text ) {
  const lines = text
    .split( /\r?\n/ )
    .map( ( line ) => line.trim() )
    .filter( Boolean );
  const urls = lines.filter( isOpenableUrl );
  if ( urls.length === 0 ) return 0;

  const tabs = await chrome.tabs.query( { windowId } );
  const activeTab = tabs.find( ( tab ) => tab.active );
  const insertIndex = activeTab ? activeTab.index + 1 : tabs.length;
  let openedCount = 0;

  for ( const url of urls ) {
    try {
      await chrome.tabs.create( {
        windowId,
        index: insertIndex + openedCount,
        url,
        active: false,
      } );
      openedCount += 1;
    } catch ( error ) {
      console.error( 'AEON skipped a URL that Chrome could not open.', error );
    }
  }
  return openedCount;
}

/** @param {string} line */
function isOpenableUrl( line ) {
  try {
    return openableProtocols.has( new URL( line ).protocol );
  } catch ( error ) {
    return false;
  }
}
