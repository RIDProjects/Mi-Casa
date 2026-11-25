import { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { useNavigation } from '@react-navigation/native';
import { createBottomTabNavigator } from '@react-navigation/bottom-tabs';
import type { BottomTabBarButtonProps } from '@react-navigation/bottom-tabs';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { MainTabParamList } from './types';
import { useAuth } from '../context/AuthContext';
import { hasModule } from '../utils/modules';
import RegisterChooser from '../components/RegisterChooser';
import type { RegisterChoice } from '../components/RegisterChooser';
import { TabBarContext } from './TabBarContext';
import { useTheme } from '../theme/ThemeContext';
import { fonts } from '../theme/tokens';
import DashboardScreen from '../screens/DashboardScreen';
import MovimientosScreen from '../screens/MovimientosScreen';
import DebtsStack from './DebtsStack';
import MasStack from './MasStack';

const Tab = createBottomTabNavigator<MainTabParamList>();

type TabName = Exclude<keyof MainTabParamList, 'Registrar'>;

const ICONS: Record<TabName, { outline: keyof typeof Ionicons.glyphMap; filled: keyof typeof Ionicons.glyphMap }> = {
  Dashboard:   { outline: 'home-outline',      filled: 'home' },
  Movimientos: { outline: 'swap-horizontal-outline', filled: 'swap-horizontal' },
  Deudas:      { outline: 'people-outline',     filled: 'people' },
  Mas:         { outline: 'ellipsis-horizontal-circle-outline', filled: 'ellipsis-horizontal-circle' },
};

const TAB_LABELS: Record<TabName, string> = {
  Dashboard:   'Inicio',
  Movimientos: 'Movimientos',
  Deudas:      'Deudas',
  Mas:         'Más',
};

/** The center "+" is an action, not a destination: it opens the movement form from any tab. */
function RegisterButton({ onPress }: BottomTabBarButtonProps) {
  const { colors } = useTheme();
  return (
    <View style={styles.registerSlot} pointerEvents="box-none">
      <Pressable
        onPress={onPress}
        accessibilityRole="button"
        accessibilityLabel="Registrar movimiento"
        style={({ pressed }) => [
          styles.register,
          { backgroundColor: colors.brand, borderColor: colors.surface, opacity: pressed ? 0.85 : 1 },
        ]}
      >
        <Ionicons name="add" size={30} color={colors.onBrand} />
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  registerSlot: { flex: 1, alignItems: 'center' },
  register: {
    width: 58,
    height: 58,
    borderRadius: 20,
    borderWidth: 4,
    marginTop: -26,
    alignItems: 'center',
    justifyContent: 'center',
    elevation: 6,
    shadowColor: '#2563eb',
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.35,
    shadowRadius: 12,
  },
});

export default function MainTabs() {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const { user } = useAuth();
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const rootNavigation = useNavigation<any>();
  const [choosing, setChoosing] = useState(false);

  const pick = (choice: RegisterChoice) => {
    setChoosing(false);
    if (choice === 'movimiento') rootNavigation.navigate('MovimientoForm', undefined);
    else rootNavigation.navigate('MainTabs', { screen: 'Mas', params: { screen: 'ShoppingList' } });
  };

  return (
    <TabBarContext.Provider value>
    <Tab.Navigator
      screenOptions={({ route }) => {
        const name = route.name as TabName;
        return {
          headerShown: false,
          tabBarStyle: {
            backgroundColor: colors.panel,
            borderTopColor: colors.border,
            borderTopWidth: 1,
            paddingBottom: 4 + insets.bottom,
            height: 62 + insets.bottom,
          },
          tabBarActiveTintColor: colors.brand,
          tabBarInactiveTintColor: colors.outline,
          tabBarLabelStyle: {
            fontFamily: fonts.semibold,
            fontSize: 11,
            marginBottom: 4,
          },
          tabBarLabel: TAB_LABELS[name],
          tabBarIcon: ({ color, size, focused }) =>
            ICONS[name] ? (
              <Ionicons name={focused ? ICONS[name].filled : ICONS[name].outline} size={size} color={color} />
            ) : null,
        };
      }}
    >
      <Tab.Screen name="Dashboard" component={DashboardScreen} />
      <Tab.Screen
        name="Movimientos"
        component={MovimientosScreen}
        options={{
          headerShown: true,
          headerTitle: 'Movimientos',
          headerStyle: { backgroundColor: colors.panel },
          headerTintColor: colors.onSurface,
          headerTitleStyle: { fontFamily: fonts.title, fontSize: 17 },
          headerShadowVisible: false,
        }}
      />
      <Tab.Screen
        name="Registrar"
        component={RegisterPlaceholder}
        options={{ tabBarButton: (props) => <RegisterButton {...props} />, tabBarLabel: '' }}
        listeners={{
          tabPress: (e) => {
            e.preventDefault();
            setChoosing(true);
          },
        }}
      />
      <Tab.Screen name="Deudas" component={DebtsStack} />
      <Tab.Screen name="Mas" component={MasStack} />
    </Tab.Navigator>
    <RegisterChooser
      visible={choosing}
      allowPurchase={hasModule(user, 'compras')}
      onPick={pick}
      onClose={() => setChoosing(false)}
    />
    </TabBarContext.Provider>
  );
}

/** Never rendered: the tab press is intercepted above. */
function RegisterPlaceholder() {
  return null;
}
