/**
 * Which vehicle a fill-up is for (FuelCombinedStates D): the organisation's
 * vehicles, in the app's sheet style. Choosing one does not assign it to the
 * driver; the fill-up is filed against it, and its odometer is the one used.
 */
import { ScrollView } from 'react-native';
import { YStack } from 'tamagui';
import { Body } from '../../ui/Text';
import { Skeleton } from '../../ui/Banner';
import { useTranslation } from '../../i18n/useTranslation';
import { useVehicles } from '../../data/useVehicles';
import { vehicleDescription } from '../../data';
import { ChoiceRow, FuelSheet } from './parts';

export interface ChosenVehicle {
    id: string;
    name?: string;
    plate?: string | null;
}

export function VehicleSheet({ visible, selectedId, onClose, onChoose }: { visible: boolean; selectedId?: string; onClose: () => void; onChoose: (vehicle: ChosenVehicle) => void }) {
    const { t } = useTranslation();
    const { vehicles, isLoading, error } = useVehicles();
    const list = (vehicles ?? []).filter((v) => v.id);
    return (
        <FuelSheet visible={visible} onClose={onClose} title={t('fuel.states.chooseVehicle')} body={t('fuel.states.chooseVehicleBody')} t={t} testID="fuel-vehicle-sheet">
            {isLoading ? (
                <YStack gap={8}>
                    <Skeleton height={56} borderRadius={16} />
                    <Skeleton height={56} borderRadius={16} />
                </YStack>
            ) : list.length ? (
                <ScrollView style={{ maxHeight: 360 }}>
                    <YStack borderRadius={16} borderWidth={1} borderColor="$border" overflow="hidden">
                        {list.map((vehicle, index) => {
                            const name = vehicle.name || vehicleDescription(vehicle) || vehicle.plate_number || vehicle.id;
                            return (
                                <ChoiceRow
                                    key={vehicle.id}
                                    first={index === 0}
                                    label={name}
                                    plate={vehicle.plate_number}
                                    selected={vehicle.id === selectedId}
                                    onPress={() => onChoose({ id: vehicle.id, name, plate: vehicle.plate_number })}
                                    testID={`fuel-vehicle-${vehicle.id}`}
                                />
                            );
                        })}
                    </YStack>
                </ScrollView>
            ) : (
                <Body fontSize={14} lineHeight={20} tone="secondary">
                    {error ? t('fuel.states.vehiclesFailed') : t('fuel.states.noVehicles')}
                </Body>
            )}
        </FuelSheet>
    );
}

export default VehicleSheet;
