const assert = require( 'node:assert/strict' );
const { readFileSync } = require( 'node:fs' );
const { test } = require( 'node:test' );
const { runInNewContext } = require( 'node:vm' );
const path = require( 'node:path' );

const root = path.resolve( __dirname, '..' );

function loadScript( file, globals ) {
  const filename = path.join( root, file );
  runInNewContext( readFileSync( filename, 'utf8' ), globals, { filename } );
}

function clone( value ) {
  return JSON.parse( JSON.stringify( value ) );
}

function startExtension( tabs, {
  clipboardAllowed = true,
  queryFails = false,
  notificationFails = false,
  createFails = false,
} = {} ) {
  let backgroundListener;
  let offscreenListener;
  let creating = false;
  let documents = 0;
  let notificationAttempts = 0;
  let dispatched = 0;
  const writes = [];
  const errors = [];
  const queries = [];
  const notifications = [];
  const created = [];
  const textarea = {
    value: '',
    selected: false,
    select() {
      this.selected = true;
    },
  };
  const document = {
    querySelector: ( selector ) => selector === 'textarea' ? textarea : null,
    execCommand( command ) {
      assert.equal( command, 'copy' );
      assert.equal( textarea.selected, true );
      textarea.selected = false;
      if ( !clipboardAllowed ) return false;
      writes.push( textarea.value );
      return true;
    },
  };
  const chrome = {
    notifications: {
      async create( id, { type, title, message, iconUrl } ) {
        notificationAttempts += 1;
        assert.equal( type, 'basic' );
        assert.equal( title, 'AEON' );
        readFileSync( path.join( root, iconUrl ) );
        if ( notificationFails ) throw new Error( 'Notification failed' );
        notifications.push( message );
        return id;
      },
    },
    tabs: {
      async query( filter ) {
        queries.push( clone( filter ) );
        if ( queryFails ) throw new Error( 'Query failed' );
        return tabs.filter( ( tab ) => tab.windowId === filter.windowId );
      },
      async create( options ) {
        if ( createFails ) throw new Error( 'Create failed' );
        created.push( clone( options ) );
        return {
          windowId: options.windowId ?? 0,
          index: options.index ?? 0,
          url: options.url,
        };
      },
    },
    runtime: {
      getURL: ( file ) => `chrome-extension://aeon/${ file }`,
      async getContexts( { contextTypes, documentUrls } ) {
        assert.equal( contextTypes.join( ',' ), 'OFFSCREEN_DOCUMENT' );
        assert.equal( documentUrls.join( ',' ), 'chrome-extension://aeon/offscreen.html' );
        return offscreenListener ? [ {} ] : [];
      },
      async sendMessage( message ) {
        assert.equal( message.type, 'copy-tab-urls' );
        return new Promise( ( resolve ) => offscreenListener( message, {}, resolve ) );
      },
      onMessage: {
        addListener( listener ) {
          backgroundListener = listener;
        },
      },
    },
    offscreen: {
      async createDocument( { url, reasons } ) {
        assert.equal( creating, false, 'Offscreen creation must be serialized' );
        assert.equal( url, 'offscreen.html' );
        assert.equal( reasons.join( ',' ), 'CLIPBOARD' );
        creating = true;
        await new Promise( setImmediate );
        const html = readFileSync( path.join( root, url ), 'utf8' );
        const script = html.match( /<script src="([^"]+)"/ )[ 1 ];
        loadScript( script, {
          document,
          chrome: { runtime: { onMessage: { addListener: ( listener ) => { offscreenListener = listener; } } } },
        } );
        documents += 1;
        creating = false;
      },
    },
  };
  loadScript( 'background.js', { chrome, URL, console: { error: ( ...args ) => errors.push( args ) } } );
  assert.equal( typeof backgroundListener, 'function', 'The worker must listen for popup requests' );

  async function waitForNotification( ticket ) {
    for ( let attempt = 0; attempt < 1000; attempt += 1 ) {
      if ( notificationAttempts >= ticket ) {
        await new Promise( setImmediate );
        await new Promise( setImmediate );
        return;
      }
      await new Promise( setImmediate );
    }
    throw new Error( 'Timed out waiting for the extension action.' );
  }

  function send( message ) {
    const ticket = ++dispatched;
    return new Promise( ( resolve, reject ) => {
      let acknowledged = false;
      try {
        backgroundListener( message, {}, ( response ) => {
          acknowledged = true;
          resolve( response );
        } );
      } catch ( error ) {
        reject( error );
        return;
      }
      if ( !acknowledged ) reject( new Error( 'The worker must acknowledge popup requests.' ) );
    } ).then( async () => {
      await waitForNotification( ticket );
    } );
  }

  return {
    send,
    raw( message ) {
      let response;
      let acknowledged = false;
      backgroundListener( message, {}, ( value ) => {
        acknowledged = true;
        response = value;
      } );
      return { acknowledged, response };
    },
    writes,
    queries,
    errors,
    notifications,
    created,
    textarea,
    get documents() { return documents; },
  };
}

function startPopup( {
  windowId = 4,
  clipboard = '',
  readClipboardFails = false,
  tabsQueryFails = false,
} = {} ) {
  const clickHandlers = new Map();
  const messages = [];
  const errors = [];
  const queries = [];
  let closed = false;
  let readCount = 0;
  const document = {
    querySelector( selector ) {
      if ( selector !== '#copy' && selector !== '#paste' ) return null;
      return {
        addEventListener( event, listener ) {
          assert.equal( event, 'click' );
          clickHandlers.set( selector, listener );
        },
      };
    },
  };
  const chrome = {
    tabs: {
      async query( filter ) {
        queries.push( clone( filter ) );
        if ( tabsQueryFails ) throw new Error( 'Tab query failed' );
        return [ { windowId, index: 0 } ];
      },
    },
    runtime: {
      async sendMessage( message ) {
        messages.push( clone( message ) );
        return { accepted: true };
      },
    },
  };
  const navigator = {
    clipboard: {
      readText() {
        readCount += 1;
        return readClipboardFails
          ? Promise.reject( new Error( 'Clipboard denied' ) )
          : Promise.resolve( clipboard );
      },
    },
  };
  const window = {
    close() {
      closed = true;
    },
  };
  loadScript( 'popup.js', {
    document,
    window,
    navigator,
    chrome,
    console: { error: ( ...args ) => errors.push( args ) },
  } );
  return {
    async click( selector ) {
      const handler = clickHandlers.get( selector );
      assert.equal( typeof handler, 'function', `Popup must bind ${ selector }` );
      await handler();
    },
    messages,
    errors,
    queries,
    get closed() { return closed; },
    get readCount() { return readCount; },
  };
}

const tabs = [
  { windowId: 4, index: 2, url: 'https://example.org/end' },
  { windowId: 9, index: 0, url: 'https://example.org/other' },
  { windowId: 4, index: 1 },
  { windowId: 4, index: 0, url: 'chrome://settings/' },
  { windowId: 4, index: 3, url: 'https://example.org/end' },
];

const pasteTabs = [
  { windowId: 4, index: 0, url: 'https://one.example/', active: false },
  { windowId: 4, index: 1, url: 'https://active.example/', active: true },
  { windowId: 4, index: 2, url: 'https://two.example/', active: false },
];

test( 'the manifest wires the popup to a Manifest V3 worker', () => {
  const manifest = JSON.parse( readFileSync( path.join( root, 'manifest.json' ), 'utf8' ) );
  assert.equal( manifest.manifest_version, 3 );
  assert.equal( manifest.background.service_worker, 'background.js' );
  assert.equal( manifest.action.default_popup, 'popup.html' );
  for ( const permission of [ 'tabs', 'offscreen', 'clipboardWrite', 'clipboardRead', 'notifications' ] ) {
    assert.ok( manifest.permissions.includes( permission ) );
  }
  const popupHtml = readFileSync( path.join( root, manifest.action.default_popup ), 'utf8' );
  assert.match( popupHtml, /id="copy"/ );
  assert.match( popupHtml, /id="paste"/ );
  assert.match( popupHtml, /<script src="popup.js"/ );
} );

test( 'copy request copies available URLs from the clicked window in tab order', async () => {
  const extension = startExtension( tabs );
  await extension.send( { type: 'copy-window-urls', windowId: 4 } );
  assert.deepEqual( extension.queries, [ { windowId: 4 } ] );
  assert.deepEqual( extension.writes, [
    'chrome://settings/\nhttps://example.org/end\nhttps://example.org/end',
  ] );
  assert.equal( extension.textarea.value, '' );
  assert.deepEqual( extension.errors, [] );
  assert.deepEqual( extension.notifications, [ 'Copied 3 tab URLs to the clipboard.' ] );
} );

test( 'a window without available URLs leaves the clipboard untouched', async () => {
  const extension = startExtension( [ { windowId: 4, index: 0, url: '' } ] );
  await extension.send( { type: 'copy-window-urls', windowId: 4 } );
  assert.deepEqual( extension.writes, [] );
  assert.equal( extension.documents, 0 );
  assert.deepEqual( extension.notifications, [ 'No tab URLs to copy in this window.' ] );
} );

test( 'rapid copy requests reuse one offscreen document and run in request order', async () => {
  const extension = startExtension( tabs );
  await Promise.all( [
    extension.send( { type: 'copy-window-urls', windowId: 9 } ),
    extension.send( { type: 'copy-window-urls', windowId: 4 } ),
  ] );
  assert.equal( extension.documents, 1 );
  assert.deepEqual( extension.writes, [
    'https://example.org/other',
    'chrome://settings/\nhttps://example.org/end\nhttps://example.org/end',
  ] );
  assert.deepEqual( extension.notifications, [
    'Copied 1 tab URL to the clipboard.',
    'Copied 3 tab URLs to the clipboard.',
  ] );
} );

test( 'a rejected clipboard write is reported and the textarea is cleared', async () => {
  const extension = startExtension( tabs, { clipboardAllowed: false } );
  await extension.send( { type: 'copy-window-urls', windowId: 4 } );
  assert.deepEqual( extension.writes, [] );
  assert.equal( extension.textarea.value, '' );
  assert.match( String( extension.errors[ 0 ]?.[ 1 ] ), /clipboard/i );
  assert.deepEqual( extension.notifications, [ 'Could not copy tab URLs. Try again.' ] );
} );

test( 'a failed tab query is reported without opening the clipboard document', async () => {
  const extension = startExtension( tabs, { queryFails: true } );
  await extension.send( { type: 'copy-window-urls', windowId: 4 } );
  assert.match( String( extension.errors[ 0 ]?.[ 1 ] ), /query failed/i );
  assert.equal( extension.documents, 0 );
  assert.deepEqual( extension.notifications, [ 'Could not copy tab URLs. Try again.' ] );
} );

test( 'a failed notification leaves the successful copy intact and later requests still run', async () => {
  const extension = startExtension( tabs, { notificationFails: true } );
  await extension.send( { type: 'copy-window-urls', windowId: 9 } );
  await extension.send( { type: 'copy-window-urls', windowId: 9 } );
  assert.deepEqual( extension.writes, [ 'https://example.org/other', 'https://example.org/other' ] );
  assert.equal( extension.errors.length, 2 );
  assert.match( String( extension.errors[ 0 ]?.[ 1 ] ), /notification failed/i );
} );

test( 'paste request opens clipboard URLs after the active tab in order', async () => {
  const extension = startExtension( pasteTabs );
  const clipboard = [
    'https://a.example/',
    '',
    '  https://b.example/  ',
    'chrome://settings/',
    'not a url',
    'https://c.example/',
  ].join( '\r\n' );
  await extension.send( { type: 'paste-tab-urls', windowId: 4, text: clipboard } );
  assert.deepEqual( extension.created, [
    { windowId: 4, index: 2, url: 'https://a.example/', active: false },
    { windowId: 4, index: 3, url: 'https://b.example/', active: false },
    { windowId: 4, index: 4, url: 'https://c.example/', active: false },
  ] );
  assert.deepEqual( extension.errors, [] );
  assert.deepEqual( extension.notifications, [ 'Opened 3 tab URLs from the clipboard.' ] );
} );

test( 'paste request with a single URL uses the singular notification', async () => {
  const extension = startExtension( pasteTabs );
  await extension.send( { type: 'paste-tab-urls', windowId: 4, text: 'https://only.example/' } );
  assert.deepEqual( extension.created, [
    { windowId: 4, index: 2, url: 'https://only.example/', active: false },
  ] );
  assert.deepEqual( extension.notifications, [ 'Opened 1 tab URL from the clipboard.' ] );
} );

test( 'paste request without openable URLs leaves tabs untouched', async () => {
  const extension = startExtension( pasteTabs );
  await extension.send( {
    type: 'paste-tab-urls',
    windowId: 4,
    text: 'chrome://settings/\n\nnot a url\njavascript:alert(1)',
  } );
  assert.deepEqual( extension.created, [] );
  assert.deepEqual( extension.queries, [] );
  assert.deepEqual( extension.notifications, [ 'No URLs found in the clipboard.' ] );
} );

test( 'a failed tab query during paste is reported', async () => {
  const extension = startExtension( pasteTabs, { queryFails: true } );
  await extension.send( { type: 'paste-tab-urls', windowId: 4, text: 'https://a.example/' } );
  assert.deepEqual( extension.created, [] );
  assert.match( String( extension.errors[ 0 ]?.[ 1 ] ), /query failed/i );
  assert.deepEqual( extension.notifications, [ 'Could not open tab URLs. Try again.' ] );
} );

test( 'URLs Chrome cannot create are skipped while the rest still open', async () => {
  const extension = startExtension( pasteTabs, { createFails: true } );
  await extension.send( {
    type: 'paste-tab-urls',
    windowId: 4,
    text: 'https://a.example/\nhttps://b.example/',
  } );
  assert.deepEqual( extension.created, [] );
  assert.equal( extension.errors.length, 2 );
  assert.match( String( extension.errors[ 0 ]?.[ 1 ] ), /create failed/i );
  assert.deepEqual( extension.notifications, [ 'No URLs found in the clipboard.' ] );
} );

test( 'popup error requests show their notifications', async () => {
  const extension = startExtension( tabs );
  await extension.send( { type: 'paste-clipboard-error' } );
  await extension.send( { type: 'copy-window-error' } );
  await extension.send( { type: 'paste-window-error' } );
  assert.deepEqual( extension.notifications, [
    'Could not read the clipboard. Try again.',
    'Could not copy tab URLs. Try again.',
    'Could not open tab URLs. Try again.',
  ] );
} );

test( 'unrelated messages are ignored by the worker', () => {
  const extension = startExtension( tabs );
  assert.equal( extension.raw( { type: 'copy-tab-urls', text: 'x' } ).acknowledged, false );
  assert.equal( extension.raw( null ).acknowledged, false );
} );

test( 'copy button sends the active window to the worker and closes the popup', async () => {
  const popup = startPopup( { windowId: 7 } );
  await popup.click( '#copy' );
  assert.deepEqual( popup.queries, [ { active: true, currentWindow: true } ] );
  assert.deepEqual( popup.messages, [ { type: 'copy-window-urls', windowId: 7 } ] );
  assert.equal( popup.readCount, 0 );
  assert.equal( popup.closed, true );
} );

test( 'paste button reads the clipboard, sends it to the worker, and closes the popup', async () => {
  const popup = startPopup( { windowId: 7, clipboard: 'https://a.example/\nhttps://b.example/' } );
  await popup.click( '#paste' );
  assert.equal( popup.readCount, 1 );
  assert.deepEqual( popup.messages, [
    { type: 'paste-tab-urls', windowId: 7, text: 'https://a.example/\nhttps://b.example/' },
  ] );
  assert.equal( popup.closed, true );
  assert.deepEqual( popup.errors, [] );
} );

test( 'paste button reports clipboard read failure and closes the popup', async () => {
  const popup = startPopup( { readClipboardFails: true } );
  await popup.click( '#paste' );
  assert.deepEqual( popup.messages, [ { type: 'paste-clipboard-error' } ] );
  assert.equal( popup.closed, true );
  assert.equal( popup.errors.length, 1 );
} );

test( 'popup reports a failed window lookup and still closes', async () => {
  const copyPopup = startPopup( { tabsQueryFails: true } );
  await copyPopup.click( '#copy' );
  assert.deepEqual( copyPopup.messages, [ { type: 'copy-window-error' } ] );
  assert.equal( copyPopup.closed, true );

  const pastePopup = startPopup( { tabsQueryFails: true, clipboard: 'https://a.example/' } );
  await pastePopup.click( '#paste' );
  assert.deepEqual( pastePopup.messages, [ { type: 'paste-window-error' } ] );
  assert.equal( pastePopup.closed, true );
} );
