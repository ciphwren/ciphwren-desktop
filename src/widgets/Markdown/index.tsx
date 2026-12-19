// SPDX-FileCopyrightText: © 2019 EteSync Authors
// SPDX-License-Identifier: GPL-3.0-only

import * as React from "react";
import { Image, Platform, StyleSheet, View, ViewInstance, ViewProps } from "react-native";
import { ActivityIndicator, Checkbox, Text, TouchableRipple } from "react-native-paper";
import { fonts, Theme, useTheme } from "../../theme";
import MarkdownDisplay, { MarkdownIt, renderRules, RenderRules } from "react-native-markdown-display";
import { useSelector } from "react-redux";
import { useIsFocused } from "@react-navigation/native";
import { dialogOpen, fontFamilies, FontFamilyKey, openExternalUrl } from "../../helpers";
import { StoreState } from "../../store";
import TaskList from "./markdown-it-tasklist";
import toggleCheckbox from "./toggle-checkbox";
import { selectionHtml } from "./copyFormatting";

const getStyles = (theme: Theme, fontSize: number, fontFamilyKey: FontFamilyKey) => {
  // The app's font has a face for every weight, the others are made bold
  const bold = (fontFamilyKey === "regular") ? { fontFamily: fonts.bold } : { fontWeight: "bold" as const };
  const semibold = (fontFamilyKey === "regular") ? { fontFamily: fonts.semibold } : { fontWeight: "bold" as const };
  const defaults = {
    header: {
      ...semibold,
      color: theme.colors.text,
      marginTop: 18,
      marginBottom: 8,
    },
    margin: 14,
  };

  const extraColors = {
    border: theme.colors.border,
    blockBackground: theme.colors.background,
    blockText: theme.colors.textBody,
    // Code stands out from the sheet (white, or the dark surface) and from quotes, inline code also by its color
    codeBackground: theme.colors.field,
    codeBorder: theme.colors.border,
    inlineCodeText: theme.colors.warning,
    link: theme.colors.accent,
  };

  return StyleSheet.create({
    body: {
      color: theme.colors.textBody,
      fontSize,
      lineHeight: Math.round(fontSize * 1.6),
      fontFamily: fontFamilies[fontFamilyKey],
    },
    heading1: {
      ...defaults.header,
      ...bold,
      fontSize: fontSize * 1.5,
      lineHeight: Math.round(fontSize * 1.5 * 1.3),
      letterSpacing: -0.3,
    },
    heading2: {
      ...defaults.header,
      fontSize: fontSize * 1.2,
      lineHeight: Math.round(fontSize * 1.2 * 1.4),
    },
    heading3: {
      ...defaults.header,
      fontSize: fontSize * 1.1,
      lineHeight: Math.round(fontSize * 1.1 * 1.4),
    },
    heading4: {
      ...defaults.header,
      fontSize: fontSize,
    },
    heading5: {
      ...defaults.header,
      fontSize: fontSize * 0.875,
    },
    heading6: {
      ...defaults.header,
      fontSize: fontSize * 0.825,
    },
    hr: {
      backgroundColor: extraColors.border,
      height: 1,
      marginVertical: 18,
    },
    blockquote: {
      backgroundColor: extraColors.blockBackground,
      borderLeftWidth: 0,
      borderRadius: 10,
      marginLeft: 0,
      marginBottom: defaults.margin,
      paddingTop: defaults.margin,
      paddingHorizontal: 18,
    },
    paragraph: {
      marginTop: 0,
      marginBottom: defaults.margin,
    },
    // react-native-web keeps Text from shrinking: in the row of a paragraph or list item, a word longer
    // than the line would then make the note wider than the window
    textgroup: {
      flexShrink: 1,
    },
    strong: {
      ...bold,
      color: theme.colors.text,
    },
    link: {
      color: extraColors.link,
      textDecorationLine: "none",
    },
    blocklink: {
      borderColor: extraColors.link,
    },
    code_inline: {
      backgroundColor: extraColors.codeBackground,
      borderWidth: 0,
      borderRadius: 4,
      color: extraColors.inlineCodeText,
      fontFamily: fontFamilies.monospace,
      padding: 3,
    },
    code_block: {
      backgroundColor: extraColors.codeBackground,
      borderColor: extraColors.codeBorder,
      borderWidth: 1,
      borderRadius: 10,
      color: extraColors.blockText,
      fontFamily: fontFamilies.monospace,
      marginBottom: defaults.margin,
      padding: defaults.margin,
    },
    fence: {
      backgroundColor: extraColors.codeBackground,
      borderColor: extraColors.codeBorder,
      borderWidth: 1,
      borderRadius: 10,
      color: extraColors.blockText,
      fontFamily: fontFamilies.monospace,
      marginBottom: defaults.margin,
      padding: defaults.margin,
    },
    table: {
      borderColor: extraColors.border,
      borderRightWidth: 0,
    },
    thead: {},
    tbody: {},
    th: {
      backgroundColor: extraColors.blockBackground,
      borderColor: extraColors.border,
      borderRightWidth: 1,
      fontWeight: "bold",
      textAlign: "center",
    },
    tr: {
      borderColor: extraColors.border,
    },
    td: {
      borderColor: extraColors.border,
      borderRightWidth: 1,
    },
    remoteImage: {
      borderColor: extraColors.border,
      borderWidth: 1,
      borderRadius: 4,
      borderStyle: "dashed",
      marginVertical: 4,
      paddingVertical: 10,
      paddingHorizontal: 12,
    },
    tasklistItem: {
      display: "flex",
      flexDirection: "row",
    },
    tasklistTextgroup: {
      fontSize: 16, // Same as in Checkbox.Item
      minHeight: 36, // Same as Checkbox.Android
      paddingVertical: 6, // Same as Checkbox.Android
      display: "flex", // The rest is to center on web
      flex: 1,
      alignItems: "center",
    },
  });
};

// The images that the user chose to load
const loadedImages = new Set<string>();

// Shows an image in its own size, or scaled down to the available width
function NoteImage(props: { src: string, alt?: string }) {
  const { src, alt } = props;
  const [size, setSize] = React.useState<{ width: number, height: number }>();
  const [failed, setFailed] = React.useState(false);
  // Whether to find out the size by loading the image, when asking for the size didn't work
  const [measure, setMeasure] = React.useState(false);

  React.useEffect(() => {
    let cancelled = false;
    setSize(undefined);
    setFailed(false);
    setMeasure(false);
    Image.getSize(src, (width, height) => {
      if (cancelled) {
        return;
      }
      if (width && height) {
        setSize({ width, height });
      } else {
        setMeasure(true);
      }
    }, () => {
      if (!cancelled) {
        // Not supported for embedded images on all platforms
        setMeasure(true);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [src]);

  if (failed) {
    return (
      <Text style={{ opacity: 0.7 }}>{alt ? `${alt} (the image could not be loaded)` : "The image could not be loaded"}</Text>
    );
  }
  if (!size && measure) {
    return (
      <Image
        source={{ uri: src }}
        style={{ width: 1, height: 1, opacity: 0 }}
        onLoad={(e) => {
          const { width, height } = (e.nativeEvent as any)?.source ?? {};
          if (width && height) {
            setSize({ width, height });
          } else {
            setFailed(true);
          }
        }}
        onError={() => setFailed(true)}
      />
    );
  }
  if (!size) {
    return (
      <ActivityIndicator style={{ alignSelf: "flex-start", margin: 12 }} />
    );
  }

  return (
    <Image
      source={{ uri: src }}
      style={{ width: "100%", maxWidth: size.width, aspectRatio: size.width / size.height }}
      resizeMode="contain"
      accessible={!!alt}
      accessibilityLabel={alt}
    />
  );
}

interface RemoteImagePropsType {
  src: string;
  alt?: string;
  style: any;
}

// Images from the internet are only loaded when asked to. Loading them tells the server
// they are on that the note was opened, and notes can come from other people.
function RemoteImage(props: RemoteImagePropsType) {
  const { src, alt, style } = props;
  const [load, setLoad] = React.useState(loadedImages.has(src));

  if (load) {
    return <NoteImage src={src} alt={alt} />;
  }

  const host = /^https?:\/\/([^/?#]+)/i.exec(src)?.[1] ?? src;
  return (
    <TouchableRipple
      style={style}
      accessibilityRole="button"
      accessibilityLabel={`Load image from ${host}`}
      onPress={() => {
        loadedImages.add(src);
        setLoad(true);
      }}
    >
      <View>
        {!!alt && (
          <Text>{alt}</Text>
        )}
        <Text style={{ opacity: 0.7 }}>Tap to load image from {host}</Text>
      </View>
    </TouchableRipple>
  );
}

const getRules = (content: string, setContent: (value: string) => void): RenderRules => {
  return {
    image: (node, _children, _parent, styles) => {
      const { src, alt } = node.attributes;
      // Images that are embedded in the note itself
      if (/^data:image\/(png|gif|jpeg|webp);base64,/i.test(src)) {
        return <NoteImage key={node.key} src={src} alt={alt} />;
      }
      // Anything else is somewhere on the internet, also when it has no scheme
      const url = (/^https?:\/\//i.test(src)) ? src : `https://${src.replace(/^\/+/, "")}`;
      return <RemoteImage key={node.key} src={url} alt={alt} style={styles.remoteImage} />;
    },
    list_item: (node, children, parent, styles, inheritedStyles) => {
      if (node.attributes.class === "task-list-item") {
        return (
          <View
            key={node.key}
            style={styles.tasklistItem}
          >
            <Checkbox
              status={node.attributes.checked === "true" ? "checked" : "unchecked"}
              // (Paper doesn't tell the web whether it's ticked)
              {...{ "aria-checked": node.attributes.checked === "true" }}
              onPress={() => toggleCheckbox(content, node.attributes.startline, node.attributes.endline, setContent)}
            />
            <View style={styles._VIEW_SAFE_bullet_list_content}>{children}</View>
          </View>
        );
      } else if (renderRules.list_item != null) {
        return renderRules.list_item(node, children, parent, styles, inheritedStyles);
      } else {
        return null;
      }
    },
    textgroup: (node, children, parent, styles, inheritedStyles) => {
      if (renderRules.textgroup != null) {
        const hasTasklistParent = parent.findIndex((p) => p.attributes?.class === "task-list-item") !== -1;
        const style = hasTasklistParent ? { textgroup: styles.tasklistTextgroup } : styles;

        return renderRules.textgroup(node, children, parent, style, inheritedStyles);
      } else {
        return null;
      }
    },
  };
};

const markdownItInstance = MarkdownIt().use(TaskList);

interface MarkdownPropsType extends ViewProps {
  content: string;
  setContent: (value: string) => void;
}

const Markdown = React.memo(function _Markdown(props: MarkdownPropsType) {
  const { content, setContent } = props;
  const theme = useTheme();
  const fontSize = useSelector((state: StoreState) => state.settings.fontSize);
  const fontFamilyKey = useSelector((state: StoreState) => state.settings.viewSettings.viewerFontFamily);
  const ref = React.useRef<ViewInstance>(null);
  const focused = useIsFocused();

  // What's copied keeps its formatting, without the theme's colours
  React.useEffect(() => {
    const root = ref.current as unknown as HTMLElement | null;
    if ((Platform.OS !== "web") || !root) {
      return undefined;
    }
    const onCopy = (e: ClipboardEvent) => {
      const html = selectionHtml(root, fontSize, fontFamilyKey === "monospace");
      if ((html === undefined) || !e.clipboardData) {
        return;
      }
      e.clipboardData.setData("text/plain", window.getSelection()!.toString());
      e.clipboardData.setData("text/html", html);
      e.preventDefault();
    };
    // (the event is the document's when the selection isn't in a text field)
    document.addEventListener("copy", onCopy);
    return () => document.removeEventListener("copy", onCopy);
  }, [fontSize, fontFamilyKey]);

  // Ctrl+A (outside of text fields) selects the note's text rather than the whole page, which the
  // browser would copy with the theme's colours
  React.useEffect(() => {
    const root = ref.current as unknown as HTMLElement | null;
    if ((Platform.OS !== "web") || !root || !focused) {
      return undefined;
    }
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      // (the key by its place, as other layouts' letters, e.g. Greek, are on the same keys)
      if ((e.code !== "KeyA") || !(e.ctrlKey || e.metaKey) || e.shiftKey || e.altKey ||
        (target instanceof HTMLInputElement) || (target instanceof HTMLTextAreaElement) || target?.isContentEditable ||
        dialogOpen() || document.querySelector('[role="menu"], [aria-modal="true"]')) {
        return;
      }
      e.preventDefault();
      const range = document.createRange();
      range.selectNodeContents(root);
      window.getSelection()?.removeAllRanges();
      window.getSelection()?.addRange(range);
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [focused]);

  return (
    <View ref={ref}>
      <MarkdownDisplay
        markdownit={markdownItInstance}
        rules={getRules(content, setContent)}
        style={getStyles(theme, fontSize, fontFamilyKey)}
        mergeStyle
        onLinkPress={(url) => {
          openExternalUrl(url);
          // (true would make it open the link again, itself, without checking it)
          return false;
        }}
      >
        {content}
      </MarkdownDisplay>
    </View>
  );
});

export default Markdown;

