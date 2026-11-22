// src/components/states/InlineFieldValidation.jsx
import React from 'react';
import { View, Text, StyleSheet } from 'react-native';

export default function InlineFieldValidation({
  error = null,
  children,
  testID = 'inline-field-validation',
}) {
  const hasError = Boolean(error);

  return (
    <View style={styles.container} testID={testID}>
      <View
        style={[
          styles.inputWrapper,
          hasError && styles.inputErrorBorder,
        ]}
      >
        {children}
      </View>
      {hasError ? (
        <Text style={styles.errorCaption} testID={`${testID}-caption`}>
          {error}
        </Text>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    width: '100%',
    marginBottom: 8,
  },
  inputWrapper: {
    width: '100%',
    borderRadius: 12,
  },
  inputErrorBorder: {
    borderColor: '#DC2626',
    borderWidth: 1.5,
  },
  errorCaption: {
    color: '#DC2626',
    fontSize: 12,
    fontWeight: '600',
    marginTop: 4,
    marginLeft: 4,
  },
});
