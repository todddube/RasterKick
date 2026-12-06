"""RasterKick colour themes, generated from the C64 palette.

- RasterKick C64: the boot screen. Light-blue border (#6A67DF: C64 light blue, 5 % darker for 4.5:1 text) (activity bar, status bar, title bar)
  around a deep-blue editor. Token colours are the C64 palette brightened to >= 4.5:1.
- RasterKick Raster Night: black screen, raster-bar accents, the same token palette.

    python3 art/make_themes.py     # from packages/extension; writes themes/*.json
"""
import json
import os

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))


def lum(hex_colour):
    def ch(c):
        c = c / 255
        return c / 12.92 if c <= 0.03928 else ((c + 0.055) / 1.055) ** 2.4
    r, g, b = (int(hex_colour[i:i + 2], 16) for i in (1, 3, 5))
    return 0.2126 * ch(r) + 0.7152 * ch(g) + 0.0722 * ch(b)


def contrast(a, b):
    la, lb = sorted((lum(a), lum(b)), reverse=True)
    return (la + 0.05) / (lb + 0.05)


# Token palette: C64 colours, brightened where needed for readability on dark blue / black.
T = {
    'fg': '#D2D0FF',          # light blue text
    'comment': '#A9A6E6',     # dim light blue
    'mnemonic': '#75CEC8',    # cyan
    'illegal': '#F0A0A6',     # light red
    'cpu65c02': '#DFA3E8',    # purple
    'directive': '#EDF171',   # yellow
    'preproc': '#F0B070',     # orange
    'label': '#A9FF9F',       # light green
    'macro': '#FFFFFF',       # white
    'builtin': '#9ED8FF',     # light cyan
    'number': '#F5C98A',      # warm yellow-orange
    'string': '#F7BFC6',      # pink (light red, lighter)
    'constant': '#E2E0FF',
    'register': '#A8E6E1',
}


def tokens(t):
    def rule(scope, colour, style=None):
        s = {'foreground': colour}
        if style:
            s['fontStyle'] = style
        return {'scope': scope, 'settings': s}

    return [
        rule(['comment', 'punctuation.definition.comment'], t['comment'], 'italic'),
        rule(['keyword.mnemonic.kickass'], t['mnemonic'], 'bold'),
        rule(['keyword.mnemonic.illegal.kickass'], t['illegal'], 'bold'),
        rule(['keyword.mnemonic.65c02.kickass'], t['cpu65c02'], 'bold'),
        rule(['keyword.other.directive', 'storage.type', 'keyword.operator.immediate', 'keyword.other.star-assignment'], t['directive']),
        rule(['keyword.control', 'keyword.control.directive.preprocessor'], t['preproc']),
        rule(['entity.name.function.label', 'variable.other.label', 'punctuation.separator.label'], t['label']),
        rule(['entity.name.function', 'entity.name.function.call', 'entity.name.type', 'entity.name.class'], t['macro'], 'bold'),
        rule(['support.function', 'support.class', 'support.type'], t['builtin']),
        rule(['constant.numeric', 'constant.language', 'constant.character'], t['number']),
        rule(['string', 'markup.inline.raw'], t['string']),
        rule(['variable.other.constant', 'variable.other.enummember'], t['constant']),
        rule(['variable.language.register'], t['register']),
        rule(['keyword', 'keyword.operator'], t['fg']),
        rule(['variable', 'variable.parameter'], t['fg']),
        rule(['markup.heading', 'entity.name.section'], t['directive'], 'bold'),
        rule(['markup.bold'], t['macro'], 'bold'),
        rule(['markup.italic'], t['fg'], 'italic'),
        rule(['markup.underline.link', 'string.other.link'], t['builtin']),
        rule(['meta.object-literal.key', 'support.type.property-name', 'entity.name.tag'], t['mnemonic']),
        rule(['entity.other.attribute-name'], t['label']),
        rule(['invalid'], t['illegal'], 'underline'),
    ]


# The 16 C64 colours for the terminal (Colodore, brightened for the "bright" slots).
ANSI = {
    'terminal.ansiBlack': '#000000', 'terminal.ansiRed': '#C46C71', 'terminal.ansiGreen': '#56AC4D',
    'terminal.ansiYellow': '#EDF171', 'terminal.ansiBlue': '#706DEB', 'terminal.ansiMagenta': '#8E3C97',
    'terminal.ansiCyan': '#75CEC8', 'terminal.ansiWhite': '#B2B2B2', 'terminal.ansiBrightBlack': '#7B7B7B',
    'terminal.ansiBrightRed': '#F0A0A6', 'terminal.ansiBrightGreen': '#A9FF9F', 'terminal.ansiBrightYellow': '#F5F7A8',
    'terminal.ansiBrightBlue': '#A9A6FF', 'terminal.ansiBrightMagenta': '#DFA3E8', 'terminal.ansiBrightCyan': '#B4F0EC',
    'terminal.ansiBrightWhite': '#FFFFFF',
}


def ui(screen, panel, border, border_fg, border_dim, accent, selection, line, fg):
    return {
        'focusBorder': accent,
        'foreground': fg,
        'descriptionForeground': T['comment'],
        'errorForeground': T['illegal'],
        'textLink.foreground': T['builtin'],
        'textLink.activeForeground': '#FFFFFF',
        'selection.background': selection,
        'widget.shadow': '#00000080',
        'icon.foreground': fg,
        # The C64 border
        'titleBar.activeBackground': border,
        'titleBar.activeForeground': border_fg,
        'titleBar.inactiveBackground': border,
        'titleBar.inactiveForeground': border_dim,
        'activityBar.background': border,
        'activityBar.foreground': border_fg,
        'activityBar.inactiveForeground': border_dim,
        'activityBar.activeBorder': border_fg,
        'activityBarBadge.background': '#EDF171',
        'activityBarBadge.foreground': '#000000',
        'statusBar.background': border,
        'statusBar.foreground': border_fg,
        'statusBar.border': border,
        'statusBar.noFolderBackground': border,
        'statusBar.debuggingBackground': '#8E3C97',
        'statusBar.debuggingForeground': '#FFFFFF',
        'statusBarItem.remoteBackground': '#EDF171',
        'statusBarItem.remoteForeground': '#000000',
        'statusBarItem.hoverBackground': '#FFFFFF33',
        # The screen
        'editor.background': screen,
        'editor.foreground': fg,
        'editorCursor.foreground': '#A9A6FF',
        'editor.selectionBackground': selection,
        'editor.inactiveSelectionBackground': selection + '99',
        'editor.lineHighlightBackground': line,
        'editor.lineHighlightBorder': line,
        'editor.findMatchBackground': '#EDF17166',
        'editor.findMatchHighlightBackground': '#EDF17133',
        'editor.wordHighlightBackground': '#75CEC833',
        'editor.wordHighlightStrongBackground': '#A9FF9F33',
        'editorLineNumber.foreground': border_dim if border_dim != border else T['comment'],
        'editorLineNumber.activeForeground': '#FFFFFF',
        'editorIndentGuide.background1': line,
        'editorIndentGuide.activeBackground1': accent,
        'editorWhitespace.foreground': '#FFFFFF22',
        'editorBracketMatch.background': '#75CEC833',
        'editorBracketMatch.border': '#75CEC8',
        'editorError.foreground': '#F0A0A6',
        'editorWarning.foreground': '#EDF171',
        'editorInfo.foreground': '#75CEC8',
        'editorGutter.addedBackground': '#56AC4D',
        'editorGutter.modifiedBackground': '#706DEB',
        'editorGutter.deletedBackground': '#C46C71',
        'editorOverviewRuler.border': panel,
        'editorWidget.background': panel,
        'editorWidget.border': accent,
        'editorSuggestWidget.background': panel,
        'editorSuggestWidget.border': accent,
        'editorSuggestWidget.selectedBackground': selection,
        'editorSuggestWidget.highlightForeground': '#EDF171',
        'editorHoverWidget.background': panel,
        'editorHoverWidget.border': accent,
        'editorGroupHeader.tabsBackground': panel,
        'editorStickyScroll.background': screen,
        'tab.activeBackground': screen,
        'tab.activeForeground': '#FFFFFF',
        'tab.activeBorderTop': '#EDF171',
        'tab.inactiveBackground': panel,
        'tab.inactiveForeground': T['comment'],
        'tab.border': panel,
        'sideBar.background': panel,
        'sideBar.foreground': fg,
        'sideBarTitle.foreground': '#FFFFFF',
        'sideBarSectionHeader.background': screen,
        'sideBarSectionHeader.foreground': '#FFFFFF',
        'list.activeSelectionBackground': selection,
        'list.activeSelectionForeground': '#FFFFFF',
        'list.inactiveSelectionBackground': line,
        'list.hoverBackground': line,
        'list.highlightForeground': '#EDF171',
        'list.focusOutline': accent,
        'panel.background': panel,
        'panel.border': accent,
        'panelTitle.activeBorder': '#EDF171',
        'panelTitle.activeForeground': '#FFFFFF',
        'panelTitle.inactiveForeground': T['comment'],
        'terminal.background': screen,
        'terminal.foreground': fg,
        'terminalCursor.foreground': '#A9A6FF',
        'input.background': screen,
        'input.foreground': fg,
        'input.border': accent,
        'input.placeholderForeground': T['comment'],
        'dropdown.background': screen,
        'dropdown.border': accent,
        'button.background': '#706DEB',
        'button.foreground': '#FFFFFF',
        'button.hoverBackground': '#8A87FF',
        'button.secondaryBackground': line,
        'button.secondaryForeground': fg,
        'badge.background': '#EDF171',
        'badge.foreground': '#000000',
        'progressBar.background': '#EDF171',
        'scrollbarSlider.background': '#706DEB55',
        'scrollbarSlider.hoverBackground': '#706DEB88',
        'scrollbarSlider.activeBackground': '#706DEBBB',
        'notifications.background': panel,
        'notifications.border': accent,
        'quickInput.background': panel,
        'menu.background': panel,
        'menu.foreground': fg,
        'menu.selectionBackground': selection,
        'debugToolBar.background': panel,
        'debugIcon.breakpointForeground': '#F0A0A6',
        'editor.stackFrameHighlightBackground': '#EDF17133',
        'editor.focusedStackFrameHighlightBackground': '#A9FF9F33',
        'gitDecoration.modifiedResourceForeground': '#EDF171',
        'gitDecoration.untrackedResourceForeground': '#A9FF9F',
        'gitDecoration.deletedResourceForeground': '#F0A0A6',
        **ANSI,
    }


THEMES = {
    'rasterkick-c64': {
        'name': 'RasterKick C64',
        'colors': ui(screen='#2A2795', panel='#24217F', border='#6A67DF', border_fg='#FFFFFF',
                     border_dim='#1A1870', accent='#706DEB', selection='#4C48D0', line='#332FAA', fg=T['fg']),
    },
    'rasterkick-raster-night': {
        'name': 'RasterKick Raster Night',
        'colors': ui(screen='#0B0A16', panel='#13122A', border='#1E1C4A', border_fg='#EDF171',
                     border_dim='#706DEB', accent='#706DEB', selection='#2E2C9B', line='#191838', fg=T['fg']),
    },
}

if __name__ == '__main__':
    out = os.path.join(ROOT, 'themes')
    os.makedirs(out, exist_ok=True)
    for slug, t in THEMES.items():
        screen = t['colors']['editor.background']
        for key, colour in T.items():
            c = contrast(colour, screen)
            assert c >= 4.5, f'{t["name"]}: {key} {colour} on {screen} is {c:.2f}:1'
        sb = contrast(t['colors']['statusBar.foreground'], t['colors']['statusBar.background'])
        assert sb >= 4.5, f'{t["name"]}: status bar {sb:.2f}:1'
        theme = {
            '$schema': 'vscode://schemas/color-theme',
            'name': t['name'],
            'type': 'dark',
            'semanticHighlighting': True,
            'colors': t['colors'],
            'tokenColors': tokens(T),
        }
        with open(os.path.join(out, f'{slug}-color-theme.json'), 'w') as f:
            json.dump(theme, f, indent=2)
            f.write('\n')
        print(f'wrote themes/{slug}-color-theme.json (min token contrast '
              f'{min(contrast(c, screen) for c in T.values()):.1f}:1, status bar {sb:.1f}:1)')
