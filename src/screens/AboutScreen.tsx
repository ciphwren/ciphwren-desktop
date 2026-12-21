// SPDX-FileCopyrightText: © 2019 EteSync Authors
// SPDX-License-Identifier: GPL-3.0-only

import { FlatList, View } from "react-native";
import { Text, List, TouchableRipple } from "react-native-paper";

import { Title } from "../widgets/Typography";
import Container from "../widgets/Container";
import Link from "../widgets/Link";
import { Logo } from "../components/Auth";
import UpdateNotice from "../components/UpdateNotice";

import * as C from "../constants";
import { useTheme } from "../theme";
import { useAppVersion } from "../appVersion";

import * as licenses from "../../licenses.json";

function generateRenderLicenseItem(pkgLicenses: any) {
  return function renderLicense(param: { item: string }) {
    const pkgName = param.item;
    const pkg = pkgLicenses[pkgName]!;
    const { publisher, repository, url } = pkg;
    const description = (publisher && (publisher.toLowerCase() !== pkgName.toLowerCase())) ? `${pkg.licenses} by ${publisher}` : pkg.licenses;
    const link = repository ?? url;
    return (
      <Link
        to={link}
        external
        renderChild={(props) => (
          <List.Item
            {...props}
            key={pkgName}
            title={pkgName}
            description={description}
            right={(props) => (<List.Icon {...props} icon="chevron-right" />)}
          />
        )}
      />
    );
  };
}

export default function AboutScreen() {
  const theme = useTheme();
  const version = useAppVersion();

  return (
    <FlatList
      style={{ backgroundColor: theme.colors.surface }}
      ListHeaderComponent={() => (
        <Container>
          <View style={{ alignItems: "center", marginBottom: 12 }}>
            <Logo size={72} />
          </View>
          <Title style={{ textAlign: "center" }}>{C.appName} {version}</Title>
          <UpdateNotice />
          <Link
            to={C.website}
            external
            renderChild={(props) => (
              <TouchableRipple {...props}>
                <Text style={{ textAlign: "center", color: theme.colors.accentText, textDecorationLine: "underline", margin: 10 }}>{C.website}</Text>
              </TouchableRipple>
            )}
          />
          <Link
            to={C.sourceCode}
            external
            renderChild={(props) => (
              <TouchableRipple {...props}>
                <Text style={{ textAlign: "center", color: theme.colors.accentText, textDecorationLine: "underline", margin: 10 }}>{C.sourceCode}</Text>
              </TouchableRipple>
            )}
          />
          <Title style={{ marginTop: 30 }}>Open Source Licenses</Title>
        </Container>
      )}
      data={Object.keys(licenses.dependencies)}
      keyExtractor={(item) => item}
      renderItem={generateRenderLicenseItem(licenses.dependencies)}
    />
  );
}
